#!/usr/bin/env python3
"""Choose confidence thresholds from held-out recognitions (utterances.jsonl written by speech/asr_eval.py).

    .venv-speech/bin/python speech/calibrate_confidence.py eval/asr/runs/A_current_ft/utterances.jsonl \\
        --decoder lm:0.5:1.5 --out models/asr-confidence/calibration.json

Method
  * "good" utterance = utterance CER <= --good-cer (default 0.10); "bad" = CER > --bad-cer (default 0.30).
  * Clips are split 50/50 into CALIBRATION and CHECK halves by a hash of the clean clip id (all noisy copies of a clip
    stay in the same half). Thresholds are chosen on the calibration half only; the check half reports how they do.
  * Feature: the candidate with the best AUROC for separating good from bad on the calibration half.
  * t_high: lowest threshold at which >= --high-precision of calibration clips above it are good.
  * t_low:  highest threshold at which >= --low-precision of calibration clips below it are bad.
  * Unintelligible: no tokens, or fewer than 0.5 clusters/s, or < 2 % non-blank frames.
"""
from __future__ import annotations

import argparse, json, sys, zlib
from datetime import date
from pathlib import Path

import numpy as np

CANDIDATES = ["tok_geo", "tok_mean", "tok_min", "neg_frac_low", "neg_nonblank_ent", "margin"]


def feat(u, name):
    f = u["features"]
    if name.startswith("neg_"):
        return -float(f.get(name[4:], 0.0))
    return float(f.get(name, 0.0))


def auroc(scores, labels):
    """P(score of a good clip > score of a bad clip)."""
    s, y = np.asarray(scores), np.asarray(labels, bool)
    pos, neg = s[y], s[~y]
    if not len(pos) or not len(neg):
        return float("nan")
    order = np.argsort(np.concatenate([pos, neg]), kind="mergesort")
    ranks = np.empty(len(order)); ranks[order] = np.arange(1, len(order) + 1)
    return float((ranks[: len(pos)].sum() - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("utterances", nargs="+")
    ap.add_argument("--decoder", default="greedy")
    ap.add_argument("--good-cer", type=float, default=0.10)
    ap.add_argument("--bad-cer", type=float, default=0.30)
    ap.add_argument("--high-precision", type=float, default=0.85)
    ap.add_argument("--low-precision", type=float, default=0.70)
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()

    utts = [json.loads(l) for p in a.utterances for l in Path(p).read_text().splitlines() if l.strip()]
    utts = [u for u in utts if u["cer_utt"].get(a.decoder) is not None]
    for u in utts:
        u["_cer"] = u["cer_utt"][a.decoder]
        u["_half"] = "cal" if zlib.crc32(u["id"].split("#")[0].encode()) % 2 == 0 else "check"
    cal = [u for u in utts if u["_half"] == "cal"]
    chk = [u for u in utts if u["_half"] == "check"]
    lab = [u for u in cal if u["_cer"] <= a.good_cer or u["_cer"] > a.bad_cer]
    y = [u["_cer"] <= a.good_cer for u in lab]
    aucs = {c: round(auroc([feat(u, c) for u in lab], y), 3) for c in CANDIDATES}
    best = max(aucs, key=lambda c: -1 if np.isnan(aucs[c]) else aucs[c])

    s = np.array([feat(u, best) for u in cal]); c = np.array([u["_cer"] for u in cal])
    grid = np.unique(s)
    t_high = next((t for t in grid if (s >= t).sum() >= 5 and (c[s >= t] <= a.good_cer).mean() >= a.high_precision), float(grid.max()) + 1e-6)
    t_low = next((t for t in grid[::-1] if (s < t).sum() >= 5 and (c[s < t] > a.bad_cer).mean() >= a.low_precision), float(grid.min()))
    t_low = min(t_low, t_high)

    def table(us):
        out = {}
        for tier in ("high", "medium", "low"):
            sel = [u for u in us if (feat(u, best) >= t_high if tier == "high" else feat(u, best) < t_low if tier == "low" else t_low <= feat(u, best) < t_high)]
            cs = np.array([u["_cer"] for u in sel]) if sel else np.array([])
            out[tier] = {"n": len(sel), "share": round(len(sel) / max(len(us), 1), 3),
                         "mean_utt_cer": round(float(cs.mean()), 3) if len(cs) else None,
                         "share_good": round(float((cs <= a.good_cer).mean()), 3) if len(cs) else None,
                         "share_bad": round(float((cs > a.bad_cer).mean()), 3) if len(cs) else None}
        return out

    result = {
        "version": 1, "date": str(date.today()), "decoder": a.decoder, "feature": best, "auroc_calibration_half": aucs,
        "thresholds": {"high": float(t_high), "low": float(t_low)},
        "unintelligible": {"min_tokens_per_s": 0.5, "min_speech_ratio": 0.02},
        "targets": {"good_cer": a.good_cer, "bad_cer": a.bad_cer, "high_precision": a.high_precision, "low_precision": a.low_precision},
        "calibrated_on": {"files": a.utterances, "clips": len(cal),
                          "datasets": sorted({u["dataset"] for u in cal}), "conditions": sorted({u["condition"] for u in cal}),
                          "age_groups": sorted({u["age_group"] for u in cal})},
        "calibration_half": table(cal), "check_half": table(chk),
        "warning": "Calibrated without real children's speech. Recalibrate on the children's validation set before trusting tiers for children.",
    }
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(json.dumps(result, indent=2, ensure_ascii=False))
    print(json.dumps({k: result[k] for k in ("feature", "auroc_calibration_half", "thresholds", "calibration_half", "check_half")}, indent=2))


if __name__ == "__main__":
    main()
