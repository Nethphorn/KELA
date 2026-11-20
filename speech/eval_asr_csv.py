#!/usr/bin/env python3
"""Character error rate of one or more recogniser checkpoints on held-out CSVs, per category.

    .venv-speech/bin/python speech/eval_asr_csv.py data/asr/synth/test.csv data/asr/fleurs/guard.csv \\
        --models Darayut/Omnilingual-ASR-Khm models/khm-asr-ft --show 6

CER ignores punctuation and spaces (finetune_asr.norm). Lower is better; 0.10 = 1 letter in 10 wrong.
"""
import argparse, csv, json, time
from collections import defaultdict
from pathlib import Path

import khm_asr
from finetune_asr import norm
from jiwer import cer


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("csvs", nargs="+")
    ap.add_argument("--models", nargs="+", default=[khm_asr.DEFAULT_REPO])
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--show", type=int, default=0, help="print this many example transcripts per CSV")
    ap.add_argument("--out", type=Path, default=None)
    a = ap.parse_args()
    clips = []
    for path in a.csvs:
        base = Path(path).parent
        with open(path, newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                clips.append((path, r.get("category") or Path(path).parent.name, khm_asr.read_audio(base / r["audio_path"]), r["reference_text"]))
    report = {}
    for m in a.models:
        model, tok, _ = khm_asr.load(m, a.device)
        t0 = time.time()
        hyps = [khm_asr.transcribe(model, tok, audio) for _, _, audio, _ in clips]
        groups = defaultdict(lambda: ([], []))
        for (path, cat, _, ref), hyp in zip(clips, hyps):
            for key in (f"{Path(path).parent.name}/{cat}", f"{Path(path).parent.name}/ALL"):
                groups[key][0].append(norm(ref)); groups[key][1].append(norm(hyp) or "-")
        report[m] = {k: round(cer(r, h), 4) for k, (r, h) in sorted(groups.items())}
        print(f"\n{m}  ({(time.time() - t0) / len(clips) * 1000:.0f} ms/clip)")
        for k, v in report[m].items():
            print(f"  {k:24s} CER {v:.1%}  (n={len(groups[k][0])})")
        if a.show:
            shown = defaultdict(int)
            for (path, _, _, ref), hyp in zip(clips, hyps):
                if shown[path] < a.show:
                    shown[path] += 1
                    print(f"    ref {ref}\n    hyp {hyp}")
    if a.out:
        a.out.write_text(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
