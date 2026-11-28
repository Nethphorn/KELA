#!/usr/bin/env python3
"""Merge asr_eval.py runs into one comparison table; optionally gate a candidate against the current model.

    .venv-speech/bin/python speech/asr_report.py eval/asr/runs/A0_hf_original eval/asr/runs/A_current_ft --out eval/asr/BASELINE.md
    # promotion gate: exit code 1 unless the candidate is at least as good where it matters
    .venv-speech/bin/python speech/asr_report.py eval/asr/runs/A_current_ft eval/asr/runs/B_ft_v2 \\
        --gate A_current_ft:greedy B_ft_v2:greedy

Only runs evaluated on the SAME manifests are comparable; the script refuses to compare runs whose manifests differ.
"""
from __future__ import annotations

import argparse, json, sys
from pathlib import Path

REAL = "dataset=fleurs/guard"
SYN = "dataset=synth/test"


def pct(x):
    return "–" if x is None else f"{x:.1%}"


def noise_avg(groups, snr):
    xs = [v["cer"] for k, v in groups.items() if k.startswith("condition=") and k.endswith(f"_snr{snr:g}")]
    return sum(xs) / len(xs) if xs else None


def row(tag, dec, s):
    g = s["decoders"][dec]["groups"]
    child = [v for k, v in g.items() if k == "age_group=child"]
    cs = g.get("code_switch=yes")
    real_math = g.get(REAL, {}).get("math_terms", {})
    syn_math = g.get(SYN, {}).get("math_terms", {})
    return {
        "system": f"{tag} / {dec}",
        "real_cer": g.get(REAL, {}).get("cer"), "real_cer_num": g.get(REAL, {}).get("cer_num"), "real_wer": g.get(REAL, {}).get("wer_khmercut"),
        "syn_cer": g.get(SYN, {}).get("cer"), "syn_wer": g.get(SYN, {}).get("wer_khmercut"),
        "syn_math_recall": syn_math.get("recall"), "math_inserted": (syn_math.get("inserted_not_said") or 0) + (real_math.get("inserted_not_said") or 0),
        "child_cer": child[0]["cer"] if child else None,
        "cs_cer": cs["cer"] if cs else None, "cs_n": cs["n"] if cs else 0,
        "short": g.get("length=short_<3s", {}).get("cer"), "medium": g.get("length=medium_3-8s", {}).get("cer"), "long": g.get("length=long_>8s", {}).get("cer"),
        "snr20": noise_avg(g, 20), "snr10": noise_avg(g, 10), "snr5": noise_avg(g, 5),
        "p50": s["decoders"][dec]["latency_ms"]["p50"], "p95": s["decoders"][dec]["latency_ms"]["p95"], "rtf": s["decoders"][dec]["latency_ms"]["rtf"],
        "mem": s["memory_mb"]["process_peak"],
        "n_real": g.get(REAL, {}).get("n"), "n_syn": g.get(SYN, {}).get("n"),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("runs", nargs="+", type=Path)
    ap.add_argument("--out", type=Path)
    ap.add_argument("--gate", nargs=2, metavar=("BASE_TAG:DEC", "CAND_TAG:DEC"))
    ap.add_argument("--tolerance", type=float, default=0.003)
    a = ap.parse_args()
    sums = {json.loads((r / "summary.json").read_text())["tag"]: json.loads((r / "summary.json").read_text()) for r in a.runs}
    ms = {t: (tuple(s["manifests"]), tuple(s["noise_of"]), tuple(s["snr"])) for t, s in sums.items()}
    if len(set(ms.values())) > 1:
        raise SystemExit(f"runs used different evaluation data, not comparable: {ms}")
    rows = [row(t, d, s) for t, s in sums.items() for d in s["decoders"]]

    first = next(iter(sums.values()))
    lines = ["| System | Real speech CER | CER (numbers as words) | WER (khmercut) | Synthetic KELA CER | Math-term recall | Math terms inserted (not said) | Child CER | Code-switch CER (n) | Short <3s | 3-8s | >8s | Noise SNR20 | SNR10 | SNR5 | p50 ms | p95 ms | RTF | Peak RAM MB |",
             "|" + "---|" * 20]
    for r in rows:
        lines.append(f"| {r['system']} | **{pct(r['real_cer'])}** | {pct(r['real_cer_num'])} | {pct(r['real_wer'])} | {pct(r['syn_cer'])} | {pct(r['syn_math_recall'])} | {r['math_inserted']} | "
                     f"{pct(r['child_cer'])} | {pct(r['cs_cer'])} ({r['cs_n']}) | {pct(r['short'])} | {pct(r['medium'])} | {pct(r['long'])} | "
                     f"{pct(r['snr20'])} | {pct(r['snr10'])} | {pct(r['snr5'])} | {r['p50']} | {r['p95']} | {r['rtf']} | {r['mem']} |")
    notes = [f"Evaluation data: {', '.join(first['manifests'])}; noisy copies of {', '.join(first['noise_of'])} at SNR {first['snr']} dB (pink + babble, seeded).",
             f"Real speech = FLEURS Khmer held-out ({rows[0]['n_real']} clips, adult read speech). Synthetic = KELA sentences spoken by TTS ({rows[0]['n_syn']} clips; sentences never trained on).",
             "Child CER: – = no real child recordings in the evaluation data. Synthetic 'child' category is TTS, not children.",
             f"Text policy {first['text_policy']} (speech/asr_text.py). Latency on {first['device']} with {first['threads']} threads, per clip, includes the acoustic model."]
    md = "\n".join(lines + [""] + [f"- {n}" for n in notes]) + "\n"
    print(md)
    if a.out:
        a.out.write_text(md)

    if a.gate:
        (bt, bd), (ct, cd) = (x.split(":", 1) for x in a.gate)
        b = next(r for r in rows if r["system"] == f"{bt} / {bd}")
        c = next(r for r in rows if r["system"] == f"{ct} / {cd}")
        checks = [
            ("real-speech CER not worse", c["real_cer"] <= b["real_cer"] + a.tolerance),
            ("noisy SNR10 CER not worse", c["snr10"] is None or c["snr10"] <= b["snr10"] + 2 * a.tolerance),
            ("no more maths words inserted that were not said", c["math_inserted"] <= b["math_inserted"]),
            ("child CER better (when child test data exists)", c["child_cer"] is None or b["child_cer"] is None or c["child_cer"] < b["child_cer"]),
            ("p95 latency within 1.5x", c["p95"] <= 1.5 * b["p95"]),
        ]
        for name, ok in checks:
            print(("PASS " if ok else "FAIL ") + name)
        if not all(ok for _, ok in checks):
            sys.exit(1)
        print("candidate passes the gate")


if __name__ == "__main__":
    main()
