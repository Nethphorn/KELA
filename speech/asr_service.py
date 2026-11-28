"""KELA's ASR inference service: preprocessing -> CTC posteriors -> decoding -> confidence, plus hypothesis checks.

Used by speech/local_speech_server.py. Configured by environment variables (all optional):

  STT_CHECKPOINT       model dir or HF id (default Darayut/Omnilingual-ASR-Khm; package.json passes models/khm-asr-ft)
  STT_DECODER          greedy | beam[:B] | lm:ALPHA:BETA[:B]   (default greedy = the old behaviour)
  STT_LM               cluster LM for lm:* decoders (default models/asr-lm/kela-cluster-4gram.json)
  STT_CONFIDENCE       calibration file (default models/asr-confidence/calibration.json; missing -> tier "uncalibrated")
  STT_VERIFY_MAX_COST  max extra CTC cost per frame for an external hypothesis to count as fitting the audio (0.5)

Audio preprocessing follows the model's own training setup exactly: ffmpeg -> mono float32 at 16 kHz (khm_asr),
per-utterance zero-mean/unit-variance normalisation (normalize_audio_, inside ctc_decoding.posteriors), chunks of at
most 20 s. Nothing else (no denoising, no AGC): the model never saw processed audio, and in tests on noisy copies
it is the model that has to cope.
"""
from __future__ import annotations

import os
import time
from pathlib import Path

import numpy as np

import asr_confidence
import asr_text
import ctc_decoding as dec
import khm_asr

ROOT = Path(__file__).resolve().parents[1]


def _decoder_from_env(spec: str):
    parts = spec.split(":")
    if parts[0] == "beam":
        return dec.BeamConfig(beam=int(parts[1]) if len(parts) > 1 else 10)
    if parts[0] == "lm":
        return dec.BeamConfig(alpha=float(parts[1]), beta=float(parts[2]), beam=int(parts[3]) if len(parts) > 3 else 10)
    return None


class AsrService:
    def __init__(self, model, tokenizer, *, checkpoint: str, decoder: str = "greedy", lm_path: str | None = None,
                 confidence_path: str | None = None, verify_max_cost: float = 0.5):
        self.model, self.tok, self.checkpoint = model, tokenizer, checkpoint
        self.decoder_name, self.decoder = decoder, _decoder_from_env(decoder)
        self.lm = dec.ClusterLM.load(lm_path) if self.decoder and self.decoder.alpha > 0 else None
        self.conf = asr_confidence.Confidence.load(confidence_path)
        self.verify_max_cost = verify_max_cost

    @classmethod
    def from_env(cls, model, tokenizer):
        return cls(model, tokenizer,
                   checkpoint=os.environ.get("STT_CHECKPOINT") or khm_asr.DEFAULT_REPO,
                   decoder=os.environ.get("STT_DECODER", "greedy"),
                   lm_path=os.environ.get("STT_LM") or str(ROOT / "models/asr-lm/kela-cluster-4gram.json"),
                   confidence_path=os.environ.get("STT_CONFIDENCE") or str(ROOT / "models/asr-confidence/calibration.json"),
                   verify_max_cost=float(os.environ.get("STT_VERIFY_MAX_COST", 0.5)))

    def recognize(self, audio: np.ndarray, *, with_confidence: bool = True) -> dict:
        t0 = time.perf_counter()
        lp = dec.posteriors(self.model, self.tok, audio)
        g = dec.greedy(lp)
        nbest = None
        if self.decoder is None:
            ids = g.ids
        else:
            hyps = dec.beam_search(lp, self.decoder, self.lm)
            ids = list(hyps[0].ids) if hyps else []
            nbest = hyps if self.decoder.alpha == 0 else None
        text = self.tok.decode(ids).strip()
        out = {"text": text, "decoder": self.decoder_name, "model": self.checkpoint}
        if with_confidence:
            if nbest is None:
                nbest = dec.beam_search(lp, dec.BeamConfig(beam=4))
            feats = dec.confidence_features(lp, g, nbest, audio)
            if self.conf:
                out["confidence"] = {**self.conf.classify(feats), "calibration": self.conf.describe()}
            else:
                out["confidence"] = {"tier": "uncalibrated", "score": round(feats["tok_geo"], 4), "calibration": None}
            out["confidence"]["features"] = {k: round(v, 4) if isinstance(v, float) else v for k, v in feats.items()}
        out["ms"] = round((time.perf_counter() - t0) * 1000, 1)
        out["_log_probs"] = lp  # for verify() on the same audio; stripped before JSON
        return out

    def verify(self, audio_or_lp, text: str) -> dict:
        """Does an external transcript (e.g. Gemini's) fit this audio acoustically?

        Scores the text with CTC forced alignment against the model's posteriors and compares it to the best
        unconstrained path. A transcript of what was really said costs only a little more than the free path; a
        guessed or hallucinated one costs much more. Digits are also tried spelled out as Khmer words (Gemini writes
        digits, children say words). Characters the model cannot emit are dropped first.
        """
        import torch
        import torch.nn.functional as F
        lp = audio_or_lp if isinstance(audio_or_lp, np.ndarray) and audio_or_lp.ndim == 2 else dec.posteriors(self.model, self.tok, audio_or_lp)
        frames = len(lp)
        if not frames:
            return {"fits": False, "extra_cost_per_frame": None, "reason": "no audio"}
        free = float(-lp.max(-1).sum())
        best, best_form = None, None
        for form in {asr_text.clean(text), asr_text.clean(asr_text.numbers_as_words(text))}:
            ids = [i for i in self.tok.encode(form) if i != self.tok.unk_id]
            if not ids or len(ids) > frames:
                continue
            cost = F.ctc_loss(torch.from_numpy(lp).unsqueeze(1), torch.tensor([ids]), torch.tensor([frames]), torch.tensor([len(ids)]),
                              blank=0, reduction="sum", zero_infinity=False).item()
            if not np.isfinite(cost):  # no valid alignment (too many repeated tokens for the frames available)
                continue
            extra = (cost - free) / frames
            if best is None or extra < best:
                best, best_form = extra, form
        if best is None:
            return {"fits": False, "extra_cost_per_frame": None, "reason": "text cannot be aligned to this audio"}
        return {"fits": best <= self.verify_max_cost, "extra_cost_per_frame": round(best, 4), "threshold": self.verify_max_cost, "form": best_form}
