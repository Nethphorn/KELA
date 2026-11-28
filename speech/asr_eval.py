#!/usr/bin/env python3
"""Reproducible ASR benchmark: one checkpoint, several decoders, identical audio, per-group metrics.

    .venv-speech/bin/python speech/asr_eval.py --model models/khm-asr-ft --tag A_current_ft \\
        --manifests data/asr/fleurs/guard.csv data/asr/synth/test.csv \\
        --noise-of data/asr/fleurs/guard.csv --snr 20 10 5 \\
        --decoders greedy beam lm:0.3:0.5 --lm models/asr-lm/kela-cluster-4gram.json \\
        --out eval/asr/runs/A_current_ft

Writes <out>/utterances.jsonl (every hypothesis + raw confidence features, reused by calibrate_confidence.py) and
<out>/summary.json. speech/asr_report.py merges several runs into one comparison table.

Manifests: CSV (audio_path, reference_text, [category, speaker_id, age_group, ...]) or JSONL in the
datasets/khmer-asr format (audio_filepath, text, speaker_id, age_group, category). Paths are relative to the manifest.

Noise: --noise-of M --snr ... adds copies of manifest M mixed at each SNR with (a) pink noise and (b) "babble" made
from three OTHER clips of the same manifest (a classroom stand-in). The mix is seeded per clip, so every run and
every model hears exactly the same noisy audio. Real classroom noise recordings (--noise-dir) are better: use them.

Determinism: greedy/beam decoding is deterministic given the checkpoint; the model runs in eval mode (no dropout,
no layerdrop). Same inputs + same checkpoint -> same numbers.
"""
from __future__ import annotations

import argparse, csv, json, platform, resource, sys, time, zlib
from collections import defaultdict
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import asr_text  # noqa: E402
import ctc_decoding as dec  # noqa: E402
import khm_asr  # noqa: E402

ROOT = HERE.parent
SR = khm_asr.SAMPLE_RATE


# ------------------------------------------------------------------------------------------------ data

def read_manifest(path: str) -> list[dict]:
    p = Path(path)
    if p.suffix == ".jsonl":
        rows = [json.loads(l) for l in p.read_text().splitlines() if l.strip()]
        rows = [{**r, "audio_path": r["audio_filepath"], "reference_text": r["text"]} for r in rows]
    else:
        with open(p, newline="", encoding="utf-8") as f:
            rows = list(csv.DictReader(f))
    out = []
    for r in rows:
        audio = khm_asr.read_audio(p.parent / r["audio_path"])
        out.append({
            "id": f"{p.parent.name}/{p.stem}/{r['audio_path']}",
            "dataset": f"{p.parent.name}/{p.stem}",
            "category": r.get("category") or "uncategorised",
            "speaker_id": r.get("speaker_id") or "",
            "age_group": r.get("age_group") or ("adult_real" if "fleurs" in str(p) else "synthetic_tts" if "synth" in str(p) else "unknown"),
            "condition": "clean",
            "ref": r["reference_text"],
            "audio": audio,
        })
    return out


def pink(n: int, rng: np.random.Generator) -> np.ndarray:
    white = rng.standard_normal(n)
    spec = np.fft.rfft(white)
    spec /= np.sqrt(np.arange(1, len(spec) + 1))
    return np.fft.irfft(spec, n).astype(np.float32)


def mix(clean: np.ndarray, noise: np.ndarray, snr_db: float) -> np.ndarray:
    noise = np.resize(noise, len(clean))
    ps, pn = np.mean(clean ** 2) + 1e-12, np.mean(noise ** 2) + 1e-12
    out = clean + noise * np.sqrt(ps / (pn * 10 ** (snr_db / 10)))
    peak = np.max(np.abs(out))
    return (out / peak * 0.9 if peak > 1 else out).astype(np.float32)


def noisy_copies(rows: list[dict], snrs: list[float], noise_dir: str | None) -> list[dict]:
    real_noise = [khm_asr.read_audio(p) for p in sorted(Path(noise_dir).glob("*")) if p.is_file()] if noise_dir else []
    out = []
    for i, r in enumerate(rows):
        rng = np.random.default_rng(zlib.crc32(r["id"].encode()))
        others = [rows[j]["audio"] for j in rng.choice([j for j in range(len(rows)) if j != i], size=min(3, len(rows) - 1), replace=False)]
        babble = sum(np.resize(o, len(r["audio"])) for o in others) if others else pink(len(r["audio"]), rng)
        kinds = {"pink": pink(len(r["audio"]), rng), "babble": babble}
        if real_noise:
            kinds = {"realnoise": real_noise[int(rng.integers(len(real_noise)))]}
        for snr in snrs:
            for kind, noise in kinds.items():
                out.append({**r, "id": f"{r['id']}#{kind}{snr:g}", "condition": f"{kind}_snr{snr:g}", "audio": mix(r["audio"], noise, snr)})
    return out


# ------------------------------------------------------------------------------------------------ decoders

def parse_decoder(spec: str):
    """greedy | beam[:B] | lm:ALPHA:BETA[:B]"""
    parts = spec.split(":")
    if parts[0] == "greedy":
        return spec, None
    if parts[0] == "beam":
        return spec, dec.BeamConfig(beam=int(parts[1]) if len(parts) > 1 else 10)
    if parts[0] == "lm":
        return spec, dec.BeamConfig(alpha=float(parts[1]), beta=float(parts[2]), beam=int(parts[3]) if len(parts) > 3 else 10)
    raise SystemExit(f"unknown decoder {spec}")


def http_transcribe(base: str, audio: np.ndarray) -> str:
    import struct, urllib.request, uuid
    pcm = (np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes()
    wav = (b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, SR, SR * 2, 2, 16)
           + b"data" + struct.pack("<I", len(pcm)) + pcm)
    b = uuid.uuid4().hex
    body = (f"--{b}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.wav\"\r\nContent-Type: audio/wav\r\n\r\n").encode() \
        + wav + f"\r\n--{b}--\r\n".encode()
    req = urllib.request.Request(base.rstrip("/") + "/audio/transcriptions", body, {"Content-Type": f"multipart/form-data; boundary={b}"})
    return json.loads(urllib.request.urlopen(req, timeout=300).read()).get("text", "").strip()


# ------------------------------------------------------------------------------------------------ metrics

def load_math_terms() -> list[str]:
    data = json.loads((ROOT / "data/asr/math_vocab.json").read_text())
    terms = {asr_text.for_cer(t["term"]) for t in data["terms"] if t["topic"] != "number_words"}
    return sorted(terms, key=len, reverse=True)


def term_hits(text: str, terms: list[str]) -> set[str]:
    s = asr_text.for_cer(text)
    found = set()
    for t in terms:  # longest first; consume so "ផលបូក" does not also count "បូក"
        if t in s:
            found.add(t); s = s.replace(t, "|")
    return found


def length_bucket(seconds: float) -> str:
    return "short_<3s" if seconds < 3 else "medium_3-8s" if seconds <= 8 else "long_>8s"


def summarise(utts: list[dict], decoder: str, terms: list[str]) -> dict:
    groups: dict[str, list[dict]] = defaultdict(list)
    for u in utts:
        keys = [f"condition={u['condition']}"]
        if u["condition"] == "clean":
            keys += ["ALL_clean", f"dataset={u['dataset']}", f"dataset={u['dataset']}|category={u['category']}",
                     f"age_group={u['age_group']}", f"length={length_bucket(u['seconds'])}",
                     "code_switch=" + ("yes" if asr_text.has_latin(u["ref"]) else "no")]
        for k in keys:
            groups[k].append(u)
    out = {}
    for k, us in sorted(groups.items()):
        refs, hyps = [u["ref"] for u in us], [u["hyp"][decoder] for u in us]
        ref_terms = [term_hits(r, terms) for r in refs]
        hyp_terms = [term_hits(h, terms) for h in hyps]
        n_ref = sum(len(t) for t in ref_terms)
        hit = sum(len(rt & ht) for rt, ht in zip(ref_terms, hyp_terms))
        inserted = sum(len(ht - rt) for rt, ht in zip(ref_terms, hyp_terms))
        out[k] = {
            "n": len(us), "speakers": len({u["speaker_id"] for u in us if u["speaker_id"]}) or None,
            "cer": round(asr_text.cer(refs, hyps), 4), "cer_num": round(asr_text.cer_num(refs, hyps), 4),
            "wer_khmercut": round(asr_text.wer(refs, hyps), 4),
            "sentence_exact": round(sum(asr_text.for_cer_num(r) == asr_text.for_cer_num(h) for r, h in zip(refs, hyps)) / len(us), 4),
            "math_terms": {"in_reference": n_ref, "recall": round(hit / n_ref, 4) if n_ref else None, "inserted_not_said": inserted},
        }
    return out


# ------------------------------------------------------------------------------------------------ main

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True, help="local checkpoint dir or HF repo id")
    ap.add_argument("--tag", required=True)
    ap.add_argument("--manifests", nargs="+", required=True)
    ap.add_argument("--noise-of", nargs="*", default=[])
    ap.add_argument("--snr", nargs="*", type=float, default=[20, 10, 5])
    ap.add_argument("--noise-dir", default=None, help="folder of real noise recordings (replaces pink/babble)")
    ap.add_argument("--decoders", nargs="+", default=["greedy"])
    ap.add_argument("--lm", default=str(ROOT / "models/asr-lm/kela-cluster-4gram.json"))
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--threads", type=int, default=4, help="torch CPU threads; fixed so latency is comparable")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--limit", type=int, default=0, help="debug: first N clips per manifest")
    ap.add_argument("--http", default=None, help="score a running OpenAI-style STT server instead of a CTC checkpoint "
                                                  "(e.g. http://127.0.0.1:8101/v1); decoder name 'http', latency includes HTTP")
    a = ap.parse_args()
    if a.http:
        a.decoders = ["http"]

    import torch
    torch.set_num_threads(a.threads)
    rss0 = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    t_load = time.time()
    model, tok = (None, None) if a.http else khm_asr.load(a.model, a.device)[:2]
    load_s = time.time() - t_load
    rss_model = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss

    decoders = [("http", None)] if a.http else [parse_decoder(d) for d in a.decoders]
    lm = dec.ClusterLM.load(a.lm) if any(c and c.alpha > 0 for _, c in decoders) else None

    rows = []
    for m in a.manifests:
        r = read_manifest(m)
        rows += r[: a.limit] if a.limit else r
    for m in a.noise_of:
        base = [r for r in rows if r["dataset"] == f"{Path(m).parent.name}/{Path(m).stem}" and r["condition"] == "clean"]
        rows += noisy_copies(base, a.snr, a.noise_dir)
    print(f"{a.tag}: {len(rows)} clips ({sum(len(r['audio']) for r in rows) / SR / 60:.1f} min), decoders {a.decoders}", flush=True)

    a.out.mkdir(parents=True, exist_ok=True)
    terms = load_math_terms()
    utts = []
    with open(a.out / "utterances.jsonl", "w", encoding="utf-8") as f:
        for i, r in enumerate(rows):
            if a.http:
                u = {k: v for k, v in r.items() if k != "audio"}
                u["seconds"] = len(r["audio"]) / SR
                t0 = time.perf_counter()
                u["hyp"] = {"http": http_transcribe(a.http, r["audio"])}
                u["ms"] = {"http": round((time.perf_counter() - t0) * 1000, 1)}
                e, n = asr_text.char_edits(u["ref"], u["hyp"]["http"])
                u["cer_utt"] = {"http": round(e / n, 4) if n else None}
                f.write(json.dumps(u, ensure_ascii=False) + "\n"); utts.append(u)
                if (i + 1) % 50 == 0:
                    print(f"  {i + 1}/{len(rows)}", flush=True)
                continue
            t0 = time.perf_counter()
            lp = dec.posteriors(model, tok, r["audio"])
            t_ac = time.perf_counter() - t0
            u = {k: v for k, v in r.items() if k != "audio"}
            u["seconds"] = len(r["audio"]) / SR
            u["hyp"], u["ms"] = {}, {}
            g = dec.greedy(lp)
            nbest = None
            for name, cfg in decoders:
                t1 = time.perf_counter()
                if cfg is None:
                    ids = g.ids
                else:
                    hyps = dec.beam_search(lp, cfg, lm)
                    ids = list(hyps[0].ids) if hyps else []
                    if cfg.alpha == 0 and nbest is None:
                        nbest = hyps
                u["hyp"][name] = tok.decode(ids).strip()
                u["ms"][name] = round((t_ac + time.perf_counter() - t1) * 1000, 1)
            if nbest is None:  # margin feature always comes from an acoustic-only beam
                nbest = dec.beam_search(lp, dec.BeamConfig(beam=4))
            u["features"] = dec.confidence_features(lp, g, nbest, r["audio"])
            for name in u["hyp"]:
                e, n = asr_text.char_edits(u["ref"], u["hyp"][name])
                u.setdefault("cer_utt", {})[name] = round(e / n, 4) if n else None
            f.write(json.dumps(u, ensure_ascii=False) + "\n")
            utts.append(u)
            if (i + 1) % 50 == 0:
                print(f"  {i + 1}/{len(rows)}", flush=True)

    rss_peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    to_mb = (lambda x: x / 1e6) if platform.system() == "Darwin" else (lambda x: x / 1e3)  # ru_maxrss: bytes on macOS, KiB on Linux
    summary = {
        "tag": a.tag, "model": a.model, "device": a.device, "threads": a.threads, "text_policy": asr_text.POLICY_VERSION,
        "manifests": a.manifests, "noise_of": a.noise_of, "snr": a.snr if a.noise_of else [], "lm": a.lm if lm else None,
        "load_seconds": round(load_s, 1),
        "memory_mb": {"process_peak": round(to_mb(rss_peak)), "model_load_delta": round(to_mb(rss_model - rss0))},
        "decoders": {},
    }
    for name, _ in decoders:
        ms = np.array([u["ms"][name] for u in utts])
        secs = np.array([u["seconds"] for u in utts])
        summary["decoders"][name] = {
            "latency_ms": {"p50": round(float(np.percentile(ms, 50))), "p95": round(float(np.percentile(ms, 95))),
                           "rtf": round(float(ms.sum() / 1000 / secs.sum()), 3)},
            "groups": summarise(utts, name, terms),
        }
    (a.out / "summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False))
    for name in summary["decoders"]:
        g = summary["decoders"][name]["groups"]
        print(f"  [{name}] " + "  ".join(f"{k}: CER {v['cer']:.1%}" for k, v in g.items() if k.startswith(("ALL", "condition="))))


if __name__ == "__main__":
    main()
