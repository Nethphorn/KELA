"""Confidence tiers for a CTC transcript, from features (ctc_decoding.confidence_features) and a calibration file.

    tier = Confidence.load(path).classify(features)   # -> {"tier": "high"|"medium"|"low"|"unintelligible", "score": ...}

The score is a raw model statistic (by default the geometric mean of per-token posteriors), NOT a probability that
the transcript is right: softmax outputs of a fine-tuned CTC model are over-confident. What makes it usable is the
calibration file written by speech/calibrate_confidence.py: thresholds chosen on held-out recordings so that, on
that data, "high" transcripts had a low character error rate and "low" ones mostly a high one. The file records what
data it was calibrated on; recalibrate when you have real children's recordings, because thresholds from adult read
speech will not transfer exactly.

Without a calibration file every transcript gets tier "uncalibrated" (and the backend keeps its old behaviour).
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

TIERS = ("high", "medium", "low", "unintelligible")


@dataclass
class Confidence:
    feature: str
    t_high: float
    t_low: float
    min_tokens_per_s: float
    min_speech_ratio: float
    meta: dict

    @classmethod
    def load(cls, path: str | Path | None) -> "Confidence | None":
        if not path or not Path(path).is_file():
            return None
        d = json.loads(Path(path).read_text())
        return cls(d["feature"], d["thresholds"]["high"], d["thresholds"]["low"], d["unintelligible"]["min_tokens_per_s"],
                   d["unintelligible"]["min_speech_ratio"], d)

    def classify(self, f: dict) -> dict:
        if f.get("n_tokens", 0) == 0 or f.get("tokens_per_s", 0) < self.min_tokens_per_s or f.get("speech_ratio", 0) < self.min_speech_ratio:
            return {"tier": "unintelligible", "score": round(float(f.get(self.feature, 0.0)), 4)}
        s = float(f.get(self.feature, 0.0))
        tier = "high" if s >= self.t_high else "low" if s < self.t_low else "medium"
        return {"tier": tier, "score": round(s, 4)}

    def describe(self) -> dict:
        return {"feature": self.feature, "calibrated_on": self.meta.get("calibrated_on"), "version": self.meta.get("version")}
