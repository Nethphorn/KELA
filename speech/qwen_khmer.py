"""Shared Qwen3-ASR Khmer code: one prompt and one set of guards for the server, the benchmark and the trainer.

Why not Qwen3ASRModel.transcribe(): "Khmer" is not in qwen-asr's SUPPORTED_LANGUAGES, so the language cannot be
forced through the API, and on quiet or empty audio the multilingual base then answers in Chinese. The Khmer
fine-tune was trained to emit "language Khmer<asr_text>" before the text, so putting exactly that at the end of the
prompt forces Khmer output. The guards:
  - silence gate: too short, or flat and quiet (room noise) -> "" (the model would otherwise invent a sentence)
  - level normalisation: quiet speech is scaled up towards a fixed peak, at most MAX_GAIN x
  - max_new_tokens from the clip length, so a stuck decoder cannot write a paragraph for 2 s of audio
  - repetition fix (qwen-asr's own) and removal of CJK characters, which are never Khmer
Training (speech/finetune_qwen_asr.py) uses train_example() with the same prompt, so train and serve match.
"""
from __future__ import annotations

import re

import numpy as np

SR = 16000
DEFAULT_MODEL = "seanghay/Qwen3-ASR-0.6B-Khmer"
LANG_TAG = "language Khmer<asr_text>"
MIN_SECONDS = 0.3
SILENCE_RANGE = 10.0     # see is_silence()
SILENCE_P95 = 0.02
TARGET_PEAK = 0.9
MAX_GAIN = 4.0           # never boost more than this: boosting room noise makes the model invent sentences
_CJK = re.compile(r"[　-〿぀-ヿ㐀-䶿一-鿿가-힯＀-￯]+")
_ZW = re.compile(r"[​‌‍﻿]")


def load(model: str = DEFAULT_MODEL, device: str = "mps", dtype=None):
    """-> qwen_asr.Qwen3ASRModel (use .model / .processor). model = HF id or a local merged checkpoint dir."""
    import torch
    from qwen_asr import Qwen3ASRModel
    if dtype is None:
        # half precision on GPUs (Apple MPS, NVIDIA CUDA): about 2x faster and half the memory; CPU stays float32
        dtype = torch.float16 if device in ("mps", "cuda") or str(device).startswith("cuda") else torch.float32
    return Qwen3ASRModel.from_pretrained(model, dtype=dtype, device_map=device, max_inference_batch_size=1, max_new_tokens=256)


def prompt(processor) -> str:
    msgs = [{"role": "system", "content": ""}, {"role": "user", "content": [{"type": "audio", "audio": ""}]}]
    return processor.apply_chat_template(msgs, add_generation_prompt=True, tokenize=False) + LANG_TAG


def level_stats(audio: np.ndarray) -> tuple[float, float]:
    """(dynamic range p95/p10 of 20 ms frame RMS, p95 frame RMS)."""
    n = len(audio) // 320
    if n == 0:
        return 0.0, 0.0
    rms = np.sqrt((audio[: n * 320].reshape(n, 320) ** 2).mean(1) + 1e-12)
    p95 = float(np.percentile(rms, 95))
    return p95 / float(np.percentile(rms, 10)), p95


def is_silence(audio: np.ndarray) -> bool:
    """Flat AND quiet = room noise, no speech. Measured 2026-11-27: rejects 0 of 299 real/synthetic speech clips
    (FLEURS guard+train, KELA synth test; even FLEURS clips peaking at 0.006 have range >= 3.6 only when loud enough),
    and rejects the near-silent browser clips (range 4-10, p95 0.008-0.016) on which the model invented sentences."""
    if float(np.abs(audio).max()) < 0.003:
        return True
    rng, p95 = level_stats(audio)
    return rng < SILENCE_RANGE and p95 < SILENCE_P95


def prepare(audio: np.ndarray) -> np.ndarray | None:
    """Silence gate + level normalisation. None = no speech."""
    audio = np.asarray(audio, np.float32)
    if len(audio) < SR * MIN_SECONDS or is_silence(audio):
        return None
    peak = float(np.abs(audio).max())
    return audio * min(MAX_GAIN, TARGET_PEAK / peak)


def clean_output(text: str) -> str:
    from qwen_asr.inference.utils import detect_and_fix_repetitions
    text = text.split("<asr_text>")[-1]
    text = _CJK.sub("", detect_and_fix_repetitions(text))
    return re.sub(r"\s+", " ", text).strip()


def max_tokens(seconds: float) -> int:
    return int(20 + 25 * seconds)  # measured ~1.2 tokens per Khmer character, ~15 characters/s: generous but bounded


def transcribe(m, audio: np.ndarray) -> str:
    """m = load(...). One clip of 16 kHz mono float32 -> Khmer text ("" for silence)."""
    import torch
    x = prepare(audio)
    if x is None:
        return ""
    inputs = m.processor(text=[prompt(m.processor)], audio=[x], return_tensors="pt", padding=True)
    inputs = inputs.to(m.model.device).to(m.model.dtype)
    with torch.inference_mode():
        out = m.model.generate(**inputs, max_new_tokens=max_tokens(len(x) / SR), do_sample=False)
    ids = out.sequences[:, inputs["input_ids"].shape[1]:]
    return clean_output(m.processor.batch_decode(ids, skip_special_tokens=True, clean_up_tokenization_spaces=False)[0])


# ------------------------------------------------------------------------------------------------ training targets

def target_text(ref: str) -> str | None:
    """Reference transcript -> the style this model writes: Khmer script, numbers as Khmer words, no punctuation or
    zero-width spaces, single spaces kept. None = not usable as a target (Latin words: the model transliterates them,
    so a Latin target would teach it to switch script)."""
    import asr_text
    t = _ZW.sub("", ref)
    if re.search(r"[A-Za-z]", t):
        return None
    t = asr_text.numbers_as_words(t)
    t = re.sub(r"[។៕៖៚!?,.;:\"'()\[\]«»“”‘’\-–—…]", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t or None


def train_example(processor, audio: np.ndarray, text: str, eos: str = "<|im_end|>"):
    """-> (prompt+target string, prepared audio, target string). Loss is taken on target+eos only."""
    x = prepare(audio)
    if x is None:
        x = np.asarray(audio, np.float32)
    return prompt(processor), x, text + eos
