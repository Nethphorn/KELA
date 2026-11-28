#!/usr/bin/env python3
"""Build datasets/khmer-asr from raw recordings: validate, normalise, de-duplicate, split by speaker, report.

    # 1. put recordings + metadata under datasets/khmer-asr/raw/<batch>/ (see datasets/khmer-asr/README.md)
    # 2. build (never modifies raw/):
    .venv-speech/bin/python speech/prepare_khmer_asr.py
    # optional: also check every transcript against the audio with the current model (slower, catches swapped files)
    .venv-speech/bin/python speech/prepare_khmer_asr.py --align-check models/khm-asr-ft
    # bring in the existing FLEURS / synthetic / record_my_voice CSVs as extra sources:
    .venv-speech/bin/python speech/prepare_khmer_asr.py --import-csv data/asr/fleurs/train.csv:fleurs:adult \\
        data/asr/synth/train.csv:synthetic:synthetic_tts

Raw metadata: <batch>/metadata.jsonl, one object per recording:
  {"audio_filepath": "audio/sample_001.wav", "text": "តើពីរបូកបីស្មើប៉ុន្មាន?", "language": "km",
   "speaker_id": "spk_014", "age_group": "child", "category": "mathematics",
   "verified": true, "verified_by": "teacher_02", "consent_id": "C-2026-014",
   "gender": "f", "age": 8, "environment": "classroom", "microphone": "tablet", "distance_cm": 40,
   "challenge": false, "notes": ""}
Required: audio_filepath, text, speaker_id, age_group, category, verified. Rows with verified != true are kept in
metadata/quarantine.jsonl and never enter train/validation/test: every transcript must be checked by a person.

Outputs
  processed/<sha>.wav          16 kHz mono PCM-16, leading/trailing silence trimmed to <= 0.25 s (raw/ untouched)
  train|validation|test/manifest.jsonl, test/challenge.jsonl
  metadata/all.jsonl           every row with every check result
  metadata/quarantine.jsonl    rows that failed a hard check, with the reason
  reports/quality_report.{md,json}

Split: by SPEAKER, deterministic (hash of speaker_id), stratified by age_group, so no voice is in two splits.
Imported sources without real speaker ids (FLEURS) or synthetic audio go to train only: they can never prove
anything about unseen Cambodian speakers. The challenge set = test-speaker rows marked challenge, noisy or
(for children) flagged by the checks; it is reported separately.
"""
from __future__ import annotations

import argparse, csv, hashlib, json, subprocess, sys, zlib
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "vendor" / "Omnilingual-ASR-Khm"))
import asr_text  # noqa: E402

ROOT = HERE.parent
SR = 16_000
REQUIRED = ("audio_filepath", "text", "speaker_id", "age_group", "category", "verified")
AGE_GROUPS = {"child", "teen", "adult", "synthetic_tts"}
CATEGORIES = {"conversation", "mathematics", "code_switch", "child_natural", "numbers", "general"}

# hard limits (row rejected) and soft limits (row kept, flagged for review)
MIN_S, MAX_S = 0.3, 20.0              # the model trained on <= 20 s; longer clips must be segmented first
MAX_CLIP_FRAC = 0.002                 # > 0.2 % of samples at full scale = clipped recording
MIN_RMS_DB = -50.0                    # quieter than this is (nearly) silence
CPS_RANGE = (0.8, 22.0)               # Khmer clusters per second of speech; outside = transcript/audio mismatch?


def probe(path: Path) -> dict:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate,channels,codec_name",
                          "-of", "json", str(path)], capture_output=True, text=True)
    try:
        s = json.loads(out.stdout)["streams"][0]
        return {"orig_sample_rate": int(s["sample_rate"]), "orig_channels": int(s["channels"]), "codec": s["codec_name"]}
    except Exception:
        return {}


def decode(path: Path) -> np.ndarray:
    out = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(SR), "pipe:1"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(out, np.float32).copy()


def energy_vad(audio: np.ndarray, frame=320) -> np.ndarray:
    """Per-20ms-frame speech flag: energy above an adaptive floor (10th percentile + 12 dB)."""
    n = len(audio) // frame
    if n == 0:
        return np.zeros(0, bool)
    e = 10 * np.log10(np.mean(audio[: n * frame].reshape(n, frame) ** 2, 1) + 1e-10)
    return e > max(np.percentile(e, 10) + 12, -55)


def trim(audio: np.ndarray, vad: np.ndarray, pad_s=0.25) -> np.ndarray:
    if not vad.any():
        return audio
    idx = np.flatnonzero(vad)
    a, b = max(0, idx[0] * 320 - int(pad_s * SR)), min(len(audio), (idx[-1] + 1) * 320 + int(pad_s * SR))
    return audio[a:b]


def write_wav(path: Path, audio: np.ndarray):
    import soundfile as sf
    path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(path, audio, SR, subtype="PCM_16")


def split_of(speaker: str, age_group: str, ratios=(0.8, 0.1, 0.1)) -> str:
    h = zlib.crc32(f"{age_group}|{speaker}".encode()) % 1000 / 1000
    return "train" if h < ratios[0] else "validation" if h < ratios[0] + ratios[1] else "test"


def load_raw(raw: Path) -> list[dict]:
    rows = []
    for meta in sorted(raw.glob("*/metadata.jsonl")):
        for i, line in enumerate(meta.read_text(encoding="utf-8").splitlines()):
            if not line.strip():
                continue
            try:
                r = json.loads(line)
            except json.JSONDecodeError as e:
                rows.append({"_batch": meta.parent.name, "_line": i + 1, "_error": f"bad JSON: {e}"}); continue
            r["_batch"], r["_line"], r["_src"] = meta.parent.name, i + 1, str(meta.parent / r.get("audio_filepath", ""))
            r.setdefault("source", "recorded")
            rows.append(r)
    return rows


def load_import(spec: str) -> list[dict]:
    path, source, age = (spec.split(":") + ["", ""])[:3]
    p = Path(path)
    rows = []
    with open(p, newline="", encoding="utf-8") as f:
        for i, r in enumerate(csv.DictReader(f)):
            spk = r.get("speaker_id") or (f"{source}:{r.get('voice', 'unknown')}" if source == "synthetic" else f"{source}:unknown:{r['audio_path']}")
            rows.append({"audio_filepath": r["audio_path"], "text": r["reference_text"], "language": "km", "speaker_id": spk,
                         "age_group": age or "adult", "category": r.get("category") or "general", "verified": True,  # FLEURS: human-transcribed corpus; synthetic: text is exact by construction
                         "verified_by": f"import:{source}", "source": source, "_batch": f"import:{p}", "_line": i + 2,
                         "_src": str(p.parent / r["audio_path"]), "_train_only": True})
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", type=Path, default=ROOT / "datasets/khmer-asr")
    ap.add_argument("--import-csv", nargs="*", default=[], help="CSV:source:age_group, e.g. data/asr/fleurs/train.csv:fleurs:adult")
    ap.add_argument("--align-check", default=None, help="checkpoint used to flag transcripts that do not fit the audio")
    ap.add_argument("--vocab", type=Path, default=ROOT / "models/khm-asr-ft/vocab.json")
    a = ap.parse_args()
    from omnilingual_asr_khm.preprocess import ClusterTokenizer
    tok = ClusterTokenizer.from_file(a.vocab)

    root = a.root
    for d in ("raw", "processed", "train", "validation", "test", "metadata", "reports"):
        (root / d).mkdir(parents=True, exist_ok=True)
    rows = load_raw(root / "raw") + [r for spec in a.import_csv for r in load_import(spec)]

    aligner = None
    if a.align_check:
        import khm_asr, torch, torch.nn.functional as F  # noqa: F401
        model, _, _ = khm_asr.load(a.align_check, "cpu")
        aligner = (khm_asr, model, torch, F)

    seen_audio: dict[str, str] = {}
    kept, quarantine = [], []
    for r in rows:
        problems, flags = [], []
        if "_error" in r:
            quarantine.append({**r, "reasons": [r["_error"]]}); continue
        missing = [k for k in REQUIRED if r.get(k) in (None, "")]
        if missing:
            problems.append(f"missing fields: {missing}")
        if r.get("verified") is not True:
            problems.append("transcript not human-verified (verified != true)")
        if r.get("age_group") not in AGE_GROUPS:
            flags.append(f"unknown age_group {r.get('age_group')!r}")
        if r.get("category") not in CATEGORIES:
            flags.append(f"non-standard category {r.get('category')!r}")
        text = asr_text.clean(r.get("text", ""))
        if not text:
            problems.append("empty transcript")
        if tok.unk_id in tok.encode(text):
            problems.append("transcript has characters outside the model vocabulary: " + "".join(sorted({t for t in tok.tokenize(text) if t not in tok.vocab})))
        if any(c.isdigit() for c in text.translate(asr_text.KH_DIGITS)):
            flags.append("digits in transcript (convention: write numbers the way they were SAID, as words)")
        src = Path(r.get("_src", ""))
        audio = None
        if not problems:
            if not src.is_file():
                problems.append(f"audio file not found: {src}")
            else:
                try:
                    info = probe(src)
                    audio = decode(src)
                except Exception as e:
                    problems.append(f"corrupt / undecodable audio: {e}")
        if audio is not None:
            dur = len(audio) / SR
            vad = energy_vad(audio)
            clip = float((np.abs(audio) >= 0.999).mean())
            rms = float(20 * np.log10(np.sqrt(np.mean(audio.astype(np.float64) ** 2)) + 1e-9))
            speech_s = float(vad.sum() * 0.02)
            digest = hashlib.sha256(np.round(audio, 4).tobytes()).hexdigest()
            checks = {**info, "duration_s": round(dur, 2), "speech_s": round(speech_s, 2), "rms_db": round(rms, 1), "clip_frac": round(clip, 5)}
            if info.get("orig_sample_rate", SR) < SR:
                flags.append(f"recorded at {info['orig_sample_rate']} Hz (< 16 kHz): upsampling cannot restore lost bandwidth")
            if info.get("orig_channels", 1) > 1:
                flags.append(f"{info['orig_channels']} channels, downmixed to mono")
            if not MIN_S <= dur <= MAX_S:
                problems.append(f"duration {dur:.1f}s outside {MIN_S}-{MAX_S}s" + (" (segment it first)" if dur > MAX_S else ""))
            if rms < MIN_RMS_DB or speech_s < 0.15:
                problems.append(f"no speech detected (rms {rms:.0f} dB, {speech_s:.2f}s speech)")
            if clip > MAX_CLIP_FRAC:
                flags.append(f"clipping: {clip:.2%} of samples at full scale")
            if digest in seen_audio:
                problems.append(f"duplicate audio of {seen_audio[digest]}")
            else:
                seen_audio[digest] = r["audio_filepath"]
            cps = len(tok.encode(text)) / max(speech_s, 0.1)
            checks["clusters_per_speech_s"] = round(cps, 1)
            if not CPS_RANGE[0] <= cps <= CPS_RANGE[1]:
                flags.append(f"{cps:.1f} clusters/s of speech: transcript may not match the audio")
            if aligner and not problems:
                khm_asr, model, torch, F = aligner
                import ctc_decoding as dec
                lp = dec.posteriors(model, tok, audio)
                ids = tok.encode(text)
                if len(ids) <= len(lp):
                    t = torch.from_numpy(lp).unsqueeze(1)
                    ref_cost = F.ctc_loss(t, torch.tensor([ids]), torch.tensor([len(lp)]), torch.tensor([len(ids)]), blank=0, reduction="sum").item()
                    free = float(-lp.max(-1).sum())
                    extra = (ref_cost - free) / max(len(lp), 1)
                    checks["align_extra_cost_per_frame"] = round(extra, 3)
                    if extra > 0.6:
                        flags.append(f"transcript fits the audio poorly (extra CTC cost {extra:.2f}/frame): listen and re-check")
            r = {**r, "checks": checks}
        if problems:
            quarantine.append({k: v for k, v in r.items() if not k.startswith("_") or k in ("_batch", "_line")} | {"reasons": problems, "flags": flags})
            continue
        sha = hashlib.sha1(f"{r['_batch']}|{r['audio_filepath']}".encode()).hexdigest()[:16]
        out_wav = root / "processed" / f"{sha}.wav"
        if not out_wav.exists():
            write_wav(out_wav, trim(audio, energy_vad(audio)))
        split = "train" if r.get("_train_only") or r["age_group"] == "synthetic_tts" else split_of(r["speaker_id"], r["age_group"])
        row = {"audio_filepath": f"../processed/{sha}.wav", "text": text, "text_original": r["text"], "language": r.get("language", "km"),
               "speaker_id": r["speaker_id"], "age_group": r["age_group"], "category": r["category"], "source": r.get("source", "recorded"),
               "split": split, "challenge": bool(r.get("challenge")) or any(k in str(r.get("environment", "")) for k in ("noisy", "outdoor", "market")),
               "code_switch": asr_text.has_latin(text), "flags": flags, "checks": r["checks"], "raw": f"{r['_batch']}/{r['audio_filepath']}",
               **{k: r[k] for k in ("gender", "age", "environment", "microphone", "distance_cm", "verified_by", "consent_id") if k in r}}
        kept.append(row)

    by_split = defaultdict(list)
    for row in kept:
        by_split[row["split"]].append(row)
    def dump(path, items):
        path.write_text("".join(json.dumps(x, ensure_ascii=False) + "\n" for x in items), encoding="utf-8")
    dump(root / "train/manifest.jsonl", by_split["train"])
    dump(root / "validation/manifest.jsonl", by_split["validation"])
    dump(root / "test/manifest.jsonl", [x for x in by_split["test"] if not x["challenge"]])
    dump(root / "test/challenge.jsonl", [x for x in by_split["test"] + by_split["validation"] if x["challenge"] or (x["age_group"] == "child" and x["flags"])])
    dump(root / "metadata/all.jsonl", kept)
    dump(root / "metadata/quarantine.jsonl", quarantine)

    # speaker leakage check (must be empty)
    spk = {s: {x["speaker_id"] for x in by_split[s]} for s in ("train", "validation", "test")}
    leaks = {f"{a_}&{b_}": sorted(spk[a_] & spk[b_]) for a_, b_ in (("train", "validation"), ("train", "test"), ("validation", "test")) if spk[a_] & spk[b_]}
    mins = lambda xs: round(sum(x["checks"]["duration_s"] for x in xs) / 60, 1)
    report = {
        "rows_in": len(rows), "kept": len(kept), "quarantined": len(quarantine),
        "quarantine_reasons": Counter(r.split(":")[0] for q in quarantine for r in q["reasons"]).most_common(),
        "flags": Counter(f.split(":")[0].split(" (")[0] for x in kept for f in x["flags"]).most_common(),
        "splits": {s: {"clips": len(by_split[s]), "minutes": mins(by_split[s]), "speakers": len(spk.get(s, set())) if s in spk else None,
                       "by_age_group": Counter(x["age_group"] for x in by_split[s]), "by_category": Counter(x["category"] for x in by_split[s]),
                       "code_switch_clips": sum(x["code_switch"] for x in by_split[s])} for s in ("train", "validation", "test")},
        "challenge_clips": sum(1 for x in by_split["test"] + by_split["validation"] if x["challenge"]),
        "speaker_leakage": leaks or "none",
        "real_child_test_speakers": len({x["speaker_id"] for x in by_split["test"] if x["age_group"] == "child"}),
    }
    (root / "reports/quality_report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False, default=dict))
    md = ["# Khmer ASR dataset quality report", "", f"Rows in: {report['rows_in']} - kept: {report['kept']} - quarantined: {report['quarantined']}", "",
          "| split | clips | minutes | speakers | child clips | code-switch clips |", "|---|---|---|---|---|---|"]
    for s, v in report["splits"].items():
        md.append(f"| {s} | {v['clips']} | {v['minutes']} | {v['speakers']} | {v['by_age_group'].get('child', 0)} | {v['code_switch_clips']} |")
    md += ["", f"Speaker leakage between splits: **{report['speaker_leakage']}**",
           f"Child speakers in test: **{report['real_child_test_speakers']}** (aim for >= 10 before trusting child CER)", "",
           "## Why rows were quarantined", *[f"- {k}: {n}" for k, n in report["quarantine_reasons"]], "",
           "## Flags on kept rows (review these)", *[f"- {k}: {n}" for k, n in report["flags"]]]
    (root / "reports/quality_report.md").write_text("\n".join(md) + "\n")
    print("\n".join(md))
    if leaks:
        raise SystemExit("speaker leakage between splits - fix speaker ids")


if __name__ == "__main__":
    main()
