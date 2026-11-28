"""CTC decoding and confidence for the Khmer cluster-CTC model (speech/khm_asr.py).

    posteriors(model, tokenizer, audio)  -> (T, V) log-probabilities, chunked like khm_asr.transcribe
    greedy(log_probs)                    -> ids + per-token confidence (identical text to model.greedy_decode)
    beam_search(log_probs, ...)          -> n-best list, optional cluster n-gram LM (ClusterLM)
    confidence_features(...)             -> raw, UNCALIBRATED features; asr_confidence.py maps them to tiers

Nothing here changes the vocabulary: the LM is over the model's own 2233 cluster tokens, and every hypothesis is a
sequence of those tokens, so decoding can only ever pick between spellings the acoustic model can emit.

Why an LM cannot "invent maths": the LM only re-ranks prefixes that already survive acoustic pruning (tokens below
`prune_logp` at a frame are never considered), and its weight `alpha` is small and chosen on held-out data where it
must not hurt non-maths speech (speech/asr_eval.py reports every category separately).
"""
from __future__ import annotations

import json
import math
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

BLANK = 0
SPACE_TOKEN = " "
NEG_INF = -1e30


def _lse(a: float, b: float) -> float:
    if a < b:
        a, b = b, a
    if b <= NEG_INF:
        return a
    return a + math.log1p(math.exp(b - a))


# ---------------------------------------------------------------------------------------------------------------------
# acoustic posteriors

def posteriors(model, tokenizer, audio: np.ndarray, chunk_seconds: int = 20, sample_rate: int = 16_000) -> np.ndarray:
    """Log-softmax over the vocabulary for every 20 ms frame, chunk by chunk (the model saw <= 20 s in training)."""
    import torch
    import torch.nn.functional as F
    from omnilingual_asr_khm.data import normalize_audio_

    device = next(model.parameters()).device
    step = chunk_seconds * sample_rate
    out = []
    with torch.no_grad():
        for start in range(0, max(len(audio), 1), step):
            chunk = audio[start:start + step]
            if len(chunk) < sample_rate // 10:
                continue
            wav = torch.from_numpy(np.ascontiguousarray(chunk)).unsqueeze(0).to(device)
            lens = torch.tensor([wav.shape[1]], device=device)
            normalize_audio_(wav, lens)
            logits, frame_lens = model(wav, lens)
            out.append(F.log_softmax(logits[0, : int(frame_lens[0])].float(), -1).cpu().numpy())
    if not out:
        return np.zeros((0, len(tokenizer.vocab)), np.float32)
    return np.concatenate(out, 0)


# ---------------------------------------------------------------------------------------------------------------------
# greedy

@dataclass
class Greedy:
    ids: list[int]
    token_conf: list[float]        # per emitted token: max posterior over the frames that emitted it
    token_frames: list[tuple[int, int]]
    n_frames: int


def greedy(log_probs: np.ndarray) -> Greedy:
    best = log_probs.argmax(-1) if len(log_probs) else np.zeros(0, int)
    ids, conf, spans = [], [], []
    prev = None
    for t, tok in enumerate(best.tolist()):
        if tok != prev and tok != BLANK:
            ids.append(tok); conf.append(float(np.exp(log_probs[t, tok]))); spans.append((t, t + 1))
        elif tok == prev and tok != BLANK:
            conf[-1] = max(conf[-1], float(np.exp(log_probs[t, tok]))); spans[-1] = (spans[-1][0], t + 1)
        prev = tok
    return Greedy(ids, conf, spans, len(log_probs))


# ---------------------------------------------------------------------------------------------------------------------
# cluster n-gram language model (interpolated Witten-Bell)

class ClusterLM:
    """Character-cluster n-gram LM over the ASR vocabulary, Witten-Bell interpolated down to a uniform distribution.

    Small (a few MB as JSON), trainable from a few hundred KB of Khmer text in seconds, and exactly aligned with the
    acoustic model's tokens. Build with speech/build_cluster_lm.py.
    """

    BOS = -1

    def __init__(self, order: int, vocab_size: int, counts: dict[int, dict[tuple, dict[int, int]]], meta: dict | None = None):
        self.order, self.V, self.meta = order, vocab_size, meta or {}
        self.counts = counts                         # n -> context tuple -> next token -> count
        self.totals = {n: {c: sum(d.values()) for c, d in cs.items()} for n, cs in counts.items()}
        self.types = {n: {c: len(d) for c, d in cs.items()} for n, cs in counts.items()}
        self._cache: dict[tuple, float] = {}

    @classmethod
    def train(cls, sequences: list[list[int]], order: int, vocab_size: int, meta: dict | None = None) -> "ClusterLM":
        counts: dict[int, dict[tuple, dict[int, int]]] = {n: defaultdict(lambda: defaultdict(int)) for n in range(order)}
        for seq in sequences:
            s = [cls.BOS] * (order - 1) + list(seq)
            for i in range(order - 1, len(s)):
                for n in range(order):  # n = context length
                    counts[n][tuple(s[i - n:i])][s[i]] += 1
        frozen = {n: {c: dict(d) for c, d in cs.items()} for n, cs in counts.items()}
        return cls(order, vocab_size, frozen, meta)

    def prob(self, context: tuple, token: int) -> float:
        context = tuple(context[-(self.order - 1):]) if self.order > 1 else ()
        context = (self.BOS,) * (self.order - 1 - len(context)) + context
        key = (context, token)
        if key in self._cache:
            return self._cache[key]
        p = 1.0 / self.V
        for n in range(self.order):  # from unigram up to the full context
            c = context[len(context) - n:] if n else ()
            total = self.totals[n].get(c)
            if not total:
                continue
            types = self.types[n][c]
            lam = total / (total + types)
            p = lam * self.counts[n][c].get(token, 0) / total + (1 - lam) * p
        if len(self._cache) > 500_000:
            self._cache.clear()
        self._cache[key] = p
        return p

    def logp(self, context: tuple, token: int) -> float:
        return math.log(self.prob(context, token))

    def perplexity(self, sequences: list[list[int]]) -> float:
        lp, n = 0.0, 0
        for seq in sequences:
            ctx: tuple = ()
            for tok in seq:
                lp += self.logp(ctx, tok); n += 1; ctx = ctx + (tok,)
        return math.exp(-lp / max(n, 1))

    def save(self, path: str | Path) -> None:
        data = {"order": self.order, "vocab_size": self.V, "meta": self.meta,
                "counts": {str(n): [[list(c), {str(k): v for k, v in d.items()}] for c, d in cs.items()] for n, cs in self.counts.items()}}
        Path(path).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))

    @classmethod
    def load(cls, path: str | Path) -> "ClusterLM":
        d = json.loads(Path(path).read_text())
        counts = {int(n): {tuple(c): {int(k): v for k, v in nxt.items()} for c, nxt in items} for n, items in d["counts"].items()}
        return cls(d["order"], d["vocab_size"], counts, d.get("meta"))


# ---------------------------------------------------------------------------------------------------------------------
# prefix beam search

@dataclass
class Hyp:
    ids: tuple
    acoustic: float   # log p(prefix | audio), CTC-summed over alignments
    lm: float         # sum of LM log-probs of the prefix (0 without an LM)
    score: float      # acoustic + alpha * lm + beta * len


@dataclass
class BeamConfig:
    beam: int = 10
    topk: int = 10              # at most this many tokens considered per frame...
    prune_logp: float = -9.0    # ...and only those with log-posterior above this (acoustic support required)
    blank_skip: float = 0.999   # frames where blank has p >= this only extend with blank (saves ~80% of the work)
    alpha: float = 0.0          # LM weight (0 = acoustic-only beam search)
    beta: float = 0.0           # per-token insertion bonus, compensates the LM's preference for short output


def beam_search(log_probs: np.ndarray, cfg: BeamConfig = BeamConfig(), lm: ClusterLM | None = None) -> list[Hyp]:
    """CTC prefix beam search. Returns hypotheses best-first. Without an LM and with beam=1 it equals greedy."""
    use_lm = lm is not None and cfg.alpha > 0
    # prefix -> [p_blank, p_nonblank] (log), plus LM score per prefix
    beams: dict[tuple, list[float]] = {(): [0.0, NEG_INF]}
    lm_score: dict[tuple, float] = {(): 0.0}
    log_blank_skip = math.log(cfg.blank_skip)

    def total(prefix, pb_pnb):
        return _lse(*pb_pnb) + (cfg.alpha * lm_score[prefix] if use_lm else 0.0) + cfg.beta * len(prefix)

    for t in range(len(log_probs)):
        row = log_probs[t]
        if row[BLANK] >= log_blank_skip:
            lb = float(row[BLANK])
            beams = {p: [_lse(pb, pnb) + lb, NEG_INF] for p, (pb, pnb) in beams.items()}
            continue
        cand = np.argpartition(-row, cfg.topk)[: cfg.topk]
        cand = [int(c) for c in cand if row[c] > cfg.prune_logp and c != BLANK]
        nxt: dict[tuple, list[float]] = defaultdict(lambda: [NEG_INF, NEG_INF])
        lb = float(row[BLANK])
        for prefix, (pb, pnb) in beams.items():
            both = _lse(pb, pnb)
            n = nxt[prefix]
            n[0] = _lse(n[0], both + lb)                         # stay, emit blank
            last = prefix[-1] if prefix else None
            for c in cand:
                lp = float(row[c])
                if c == last:
                    n[1] = _lse(n[1], pnb + lp)                  # repeat collapses into the same prefix
                    ext = prefix + (c,)
                    e = nxt[ext]; e[1] = _lse(e[1], pb + lp)     # a blank in between makes it a new token
                else:
                    ext = prefix + (c,)
                    e = nxt[ext]; e[1] = _lse(e[1], both + lp)
                if ext not in lm_score:
                    lm_score[ext] = lm_score[prefix] + (lm.logp(prefix, c) if use_lm else 0.0)
        ranked = sorted(nxt.items(), key=lambda kv: total(kv[0], kv[1]), reverse=True)[: cfg.beam]
        beams = {p: v for p, v in ranked}
    out = [Hyp(p, _lse(*v), lm_score.get(p, 0.0), total(p, v)) for p, v in beams.items()]
    return sorted(out, key=lambda h: h.score, reverse=True)


# ---------------------------------------------------------------------------------------------------------------------
# confidence features (raw; see asr_confidence.py for calibration)

def confidence_features(log_probs: np.ndarray, g: Greedy, nbest: list[Hyp] | None = None, audio: np.ndarray | None = None,
                        sample_rate: int = 16_000) -> dict:
    """Utterance-level features that correlate with recognition errors. NOT probabilities of being right.

    tok_mean      mean over emitted tokens of the token's max frame posterior
    tok_geo       geometric mean of the same (punishes one very unsure token more)
    tok_min       least confident token
    frac_low      share of tokens with posterior < 0.5
    nonblank_ent  mean entropy (nats) of frames whose best label is not blank
    margin        (best - second best) acoustic log-prob per frame from the n-best list, if given
    tokens_per_s  speaking rate in clusters/second (0 = nothing recognised)
    speech_ratio  share of 20 ms frames whose best label is not blank
    rms_db        loudness of the input audio
    """
    f: dict = {"n_tokens": len(g.ids), "n_frames": g.n_frames}
    conf = np.array(g.token_conf) if g.token_conf else np.zeros(0)
    f["tok_mean"] = float(conf.mean()) if len(conf) else 0.0
    f["tok_geo"] = float(np.exp(np.log(np.clip(conf, 1e-6, 1)).mean())) if len(conf) else 0.0
    f["tok_min"] = float(conf.min()) if len(conf) else 0.0
    f["frac_low"] = float((conf < 0.5).mean()) if len(conf) else 1.0
    if len(log_probs):
        best = log_probs.argmax(-1)
        nb = best != BLANK
        p = np.exp(log_probs[nb]) if nb.any() else None
        f["nonblank_ent"] = float((-(p * log_probs[nb]).sum(-1)).mean()) if p is not None else 0.0
        f["speech_ratio"] = float(nb.mean())
    else:
        f["nonblank_ent"], f["speech_ratio"] = 0.0, 0.0
    seconds = g.n_frames * 0.02
    f["tokens_per_s"] = len(g.ids) / seconds if seconds else 0.0
    if nbest and len(nbest) > 1 and g.n_frames:
        f["margin"] = float((nbest[0].acoustic - nbest[1].acoustic) / g.n_frames)
    elif nbest:
        f["margin"] = 1.0
    if audio is not None and len(audio):
        f["rms_db"] = float(20 * np.log10(np.sqrt(np.mean(audio.astype(np.float64) ** 2)) + 1e-9))
        f["clip_frac"] = float((np.abs(audio) >= 0.999).mean())
        f["seconds"] = len(audio) / sample_rate
    return f
