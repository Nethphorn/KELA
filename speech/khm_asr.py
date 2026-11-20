"""Load and run the Khmer CTC model (Darayut/Omnilingual-ASR-Khm) outside its own repo.

The architecture code lives in speech/vendor/Omnilingual-ASR-Khm (MIT, pinned commit 219e43a). Building the model
first loads Meta's public omniASR_CTC_300M encoder through fairseq2 (~1.3 GB, cached under ~/.cache/fairseq2), then
every weight is overwritten by the Khmer checkpoint.

A checkpoint is either a Hugging Face repo id or a local directory holding model.safetensors + config.json + vocab.json
(the layout speech/finetune_asr.py writes).
"""
import json, os, subprocess, sys
from pathlib import Path

VENDOR = Path(__file__).resolve().parent / "vendor" / "Omnilingual-ASR-Khm"
sys.path.insert(0, str(VENDOR))

import numpy as np
import torch
from omnilingual_asr_khm.data import normalize_audio_
from omnilingual_asr_khm.model import BLANK_ID, ClusterCTCModel, ModelConfig
from omnilingual_asr_khm.preprocess import ClusterTokenizer

DEFAULT_REPO = "Darayut/Omnilingual-ASR-Khm"
SAMPLE_RATE = 16_000
CHUNK_SECONDS = 20  # the model was trained on clips of at most 20 s


def load(checkpoint=None, device="cpu", *, train=False):
    """Return (model, tokenizer, config dict)."""
    from safetensors.torch import load_file
    src = Path(checkpoint) if checkpoint and Path(checkpoint).is_dir() else None
    if src:
        weights, config_path, vocab_path = src / "model.safetensors", src / "config.json", src / "vocab.json"
    else:
        from huggingface_hub import hf_hub_download
        repo = checkpoint or DEFAULT_REPO
        weights, config_path, vocab_path = (hf_hub_download(repo, f) for f in ("model.safetensors", "config.json", "vocab.json"))
    config = json.loads(Path(config_path).read_text())
    tokenizer = ClusterTokenizer.from_file(vocab_path)
    if tokenizer.vocab_size != config["vocab_size"]:
        raise ValueError(f"vocab size {tokenizer.vocab_size} != checkpoint {config['vocab_size']}")
    # The published config names "omniASR_CTC_300M_local", which only exists after the upstream setup script has run.
    # Empty resolves to the public fairseq2 asset of the same architecture; the weights are replaced below anyway.
    model = ClusterCTCModel(ModelConfig(**{**config, "asset": "", "gradient_checkpointing": train}))
    model.load_state_dict(load_file(str(weights)))
    model.to(device).train(train)
    return model, tokenizer, config


def decode_audio(raw: bytes) -> np.ndarray:
    """Any container/codec the browser sends (webm/opus, ogg, wav...) -> mono float32 at 16 kHz, via ffmpeg."""
    out = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", "pipe:0", "-f", "f32le", "-ac", "1", "-ar", str(SAMPLE_RATE), "pipe:1"],
                         input=raw, capture_output=True, check=True).stdout
    return np.frombuffer(out, dtype=np.float32).copy()


def read_audio(path) -> np.ndarray:
    return decode_audio(Path(path).read_bytes())


@torch.no_grad()
def score_candidates(model, tokenizer, audio: np.ndarray, candidates: list[list[str]]):
    """Constrained recognition: how well does the audio fit each candidate (each a list of alternative spellings)?

    Returns (best index or None, posterior per candidate). CTC gives -log p(text | audio) for any text, so instead of
    hoping the free transcript is spelled exactly like an option, every spoken form of every option is scored and the
    likeliest wins. None means no option clearly fits: the margin is too small, or the best forced alignment is far
    worse than the unconstrained one (the child said something else).
    """
    import torch.nn.functional as F
    device = next(model.parameters()).device
    wav = torch.from_numpy(audio[: CHUNK_SECONDS * SAMPLE_RATE]).unsqueeze(0).to(device)
    lens = torch.tensor([wav.shape[1]], device=device)
    normalize_audio_(wav, lens)
    logits, frame_lens = model(wav, lens)
    log_probs = F.log_softmax(logits.float(), -1)
    frames = int(frame_lens[0])
    free = -log_probs[0, :frames].max(-1).values.sum().item()  # cost of the best unconstrained path

    def cost(forms):  # one batched CTC call over every spelling of an option; the cheapest spelling counts
        ids = [i for i in (tokenizer.encode(f) for f in forms) if 0 < len(i) <= frames]
        if not ids:
            return float("inf")
        targets = torch.nn.utils.rnn.pad_sequence([torch.tensor(i) for i in ids], batch_first=True)
        lp = log_probs[:, :frames].expand(len(ids), -1, -1).transpose(0, 1)
        return F.ctc_loss(lp, targets, torch.full((len(ids),), frames), torch.tensor([len(i) for i in ids]),
                          blank=BLANK_ID, reduction="none", zero_infinity=False).min().item()

    best_cost = torch.tensor([cost(forms) for forms in candidates])
    posterior = torch.softmax(-best_cost, 0)
    i = int(posterior.argmax())
    fits = (best_cost[i].item() - free) / max(frames, 1) < MAX_EXTRA_COST_PER_FRAME
    return (i if posterior[i] >= MIN_POSTERIOR and fits else None), posterior.tolist()


MIN_POSTERIOR = float(os.environ.get("STT_MATCH_MIN_POSTERIOR", 0.85))  # calibrated on synthetic speech; retune on real
MAX_EXTRA_COST_PER_FRAME = 0.5


@torch.no_grad()
def transcribe(model, tokenizer, audio: np.ndarray) -> str:
    device = next(model.parameters()).device
    step = CHUNK_SECONDS * SAMPLE_RATE
    parts = []
    for start in range(0, max(len(audio), 1), step):
        chunk = audio[start:start + step]
        if len(chunk) < SAMPLE_RATE // 10:  # under 0.1 s: nothing to recognise
            continue
        wav = torch.from_numpy(chunk).unsqueeze(0).to(device)
        lens = torch.tensor([wav.shape[1]], device=device)
        normalize_audio_(wav, lens)
        logits, frame_lens = model(wav, lens)
        parts.append(tokenizer.decode(model.greedy_decode(logits, frame_lens)[0]))
    return "".join(parts).strip()
