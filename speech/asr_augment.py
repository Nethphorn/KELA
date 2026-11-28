"""Mild, on-the-fly audio augmentation for ASR fine-tuning. Originals on disk are never modified.

Every transform is deliberately gentle so Khmer pronunciation stays intact (vowel length and final consonants carry
meaning in Khmer: aggressive time-stretch or pitch-shift can turn one word into another):

  gain     +-6 dB                           (quiet / loud children, different mic gain)
  speed    0.92-1.08 by resampling          (fast / slow talkers; changes pitch by <= 1.4 semitones)
  reverb   RT60 0.15-0.5 s synthetic room   (classroom, small room)
  noise    SNR 10-30 dB: real noise files if given (--noise-dir), else pink noise or babble from other clips
  bandlim  low-pass 3.5-7 kHz               (cheap tablet / phone microphones)

No pitch-shift by default: shifting adult voices up does not make child speech, and it was already tried in the
synthetic set. Real children's recordings are the fix for child speech; augmentation only adds robustness.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np

SR = 16_000


@dataclass
class AugmentConfig:
    p_gain: float = 0.5
    p_speed: float = 0.3
    p_reverb: float = 0.2
    p_noise: float = 0.4
    p_bandlim: float = 0.1
    speed: tuple = (0.92, 1.08)
    snr_db: tuple = (10.0, 30.0)
    rt60: tuple = (0.15, 0.5)


class Augmenter:
    def __init__(self, cfg: AugmentConfig = AugmentConfig(), noise_dir: str | None = None, babble_pool: list[np.ndarray] | None = None, seed: int = 0):
        self.cfg, self.rng = cfg, np.random.default_rng(seed)
        self.noises = []
        if noise_dir:
            import khm_asr
            self.noises = [khm_asr.read_audio(p) for p in sorted(Path(noise_dir).glob("*")) if p.is_file()]
        self.babble = babble_pool or []

    def __call__(self, audio: np.ndarray) -> np.ndarray:
        c, r = self.cfg, self.rng
        x = audio.astype(np.float32, copy=True)
        if r.random() < c.p_speed:
            x = self._speed(x, r.uniform(*c.speed))
        if r.random() < c.p_reverb:
            x = self._reverb(x, r.uniform(*c.rt60))
        if r.random() < c.p_bandlim:
            x = self._lowpass(x, r.uniform(3500, 7000))
        if r.random() < c.p_noise:
            x = self._noise(x, r.uniform(*c.snr_db))
        if r.random() < c.p_gain:
            x = x * 10 ** (r.uniform(-6, 6) / 20)
        peak = np.abs(x).max()
        return (x / peak * 0.95 if peak > 1 else x).astype(np.float32)

    @staticmethod
    def _speed(x, factor):
        n = int(round(len(x) / factor))
        return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)

    def _reverb(self, x, rt60):
        from scipy.signal import fftconvolve
        t = np.arange(int(rt60 * SR)) / SR
        ir = self.rng.standard_normal(len(t)) * np.exp(-6.9 * t / rt60)
        ir[0] = 1.0
        ir /= np.sqrt((ir ** 2).sum())
        wet = fftconvolve(x, ir.astype(np.float32))[: len(x)]
        return (0.6 * x + 0.4 * wet / (np.abs(wet).max() + 1e-9) * np.abs(x).max()).astype(np.float32)

    @staticmethod
    def _lowpass(x, cutoff):
        from scipy.signal import butter, sosfilt
        return sosfilt(butter(6, cutoff, fs=SR, output="sos"), x).astype(np.float32)

    def _noise(self, x, snr):
        r = self.rng
        if self.noises:
            src = self.noises[int(r.integers(len(self.noises)))]
            start = int(r.integers(max(1, len(src) - len(x))))
            noise = np.resize(src[start:start + len(x)], len(x))
        elif self.babble and r.random() < 0.5:
            k = min(3, len(self.babble))
            noise = sum(np.resize(self.babble[int(i)], len(x)) for i in r.choice(len(self.babble), k, replace=False))
        else:
            spec = np.fft.rfft(r.standard_normal(len(x)))
            noise = np.fft.irfft(spec / np.sqrt(np.arange(1, len(spec) + 1)), len(x))
        ps, pn = np.mean(x ** 2) + 1e-12, np.mean(noise ** 2) + 1e-12
        return (x + noise * np.sqrt(ps / (pn * 10 ** (snr / 10)))).astype(np.float32)
