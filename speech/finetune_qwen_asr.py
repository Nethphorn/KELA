#!/usr/bin/env python3
"""Fine-tune seanghay/Qwen3-ASR-0.6B-Khmer for KELA (LoRA on the text decoder; the audio encoder stays frozen).

    .venv-qwenasr/bin/python speech/finetune_qwen_asr.py --out models/qwen-asr-kela-v1          # default data
    .venv-qwenasr/bin/python speech/finetune_qwen_asr.py --out models/qwen-asr-kela-v2 \
        --train data/asr/me/train.csv:3 data/asr/fleurs/train.csv:1 data/asr/synth/train.csv:1 \
        --val data/asr/me/val.csv data/asr/synth/val.csv

Manifests: CSV with audio_path (relative to the CSV) and reference_text, as written by speech/record_my_voice.py and
the existing data/asr sets. "path:N" repeats a manifest N times per epoch (your own voice should weigh most).
Rows whose reference contains Latin letters are skipped (see qwen_khmer.target_text). Clips > --max-seconds skipped.

Measured, not assumed: before training and after every epoch the model transcribes every --val clip with the same
code the server uses (qwen_khmer.transcribe) and the CER (numbers as words, asr_text policy) is logged. Only the
epoch with the lowest validation CER is kept; if no epoch beats the untrained model, nothing is merged and the
script says so. Output:
    <out>/adapter-epN/        LoRA weights per epoch (resume with --resume)
    <out>/log.jsonl           per-epoch loss + validation CER, per set
    <out>/merged/             best epoch merged into a normal checkpoint: QWEN_ASR_MODEL=<out>/merged
Never writes into the base model or an existing --out/merged unless --overwrite.
"""
import argparse, csv, json, random, sys, time
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import asr_text  # noqa: E402
import qwen_khmer as q  # noqa: E402

ROOT = HERE.parent
LORA_TARGETS = r"thinker\.model\.layers\.\d+\.(self_attn\.(q|k|v|o)_proj|mlp\.(gate|up|down)_proj)"


def read_audio(path):
    import subprocess
    out = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(q.SR), "pipe:1"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(out, np.float32).copy()


def load_manifest(spec, max_seconds):
    path, _, rep = spec.partition(":")
    p = ROOT / path if not Path(path).is_absolute() else Path(path)
    if not p.exists():
        print(f"  (skip {path}: not found)"); return [], 0
    rows, skipped = [], 0
    with open(p, newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            tgt = q.target_text(r["reference_text"])
            if not tgt:
                skipped += 1; continue
            audio = read_audio(p.parent / r["audio_path"])
            if len(audio) > max_seconds * q.SR or len(audio) < q.SR * q.MIN_SECONDS:
                skipped += 1; continue
            rows.append({"set": f"{p.parent.name}/{p.stem}", "audio": audio, "ref": r["reference_text"], "target": tgt})
    print(f"  {path}: {len(rows)} clips ({sum(len(r['audio']) for r in rows) / q.SR / 60:.1f} min), {skipped} skipped, x{int(rep or 1)}")
    return rows, int(rep or 1)


def evaluate(m, rows):
    m.model.eval()
    by_set, all_r, all_h = {}, [], []
    for r in rows:
        h = q.transcribe(m, r["audio"])
        by_set.setdefault(r["set"], ([], []))
        by_set[r["set"]][0].append(r["ref"]); by_set[r["set"]][1].append(h)
        all_r.append(r["ref"]); all_h.append(h)
    res = {s: round(asr_text.cer_num(a, b), 4) for s, (a, b) in by_set.items()}
    res["ALL"] = round(asr_text.cer_num(all_r, all_h), 4)
    return res, list(zip(all_r, all_h))


def encode(m, row, device):
    """One training example -> model inputs with labels on target + <|im_end|> only."""
    import torch
    prompt, audio, target = q.train_example(m.processor, row["audio"], row["target"])
    full = m.processor(text=[prompt + target], audio=[audio], return_tensors="pt", padding=False)
    n_prompt = m.processor(text=[prompt], audio=[audio], return_tensors="pt", padding=False)["input_ids"].shape[1]
    labels = full["input_ids"].clone()
    labels[:, :n_prompt] = -100
    full["labels"] = labels
    return {k: (v.to(device) if hasattr(v, "to") else v) for k, v in full.items()}


def noise_clip(rng):
    """1-5 s of quiet room-like noise (pink or white, sometimes a faint hum), no speech."""
    n = int(rng.uniform(1, 5) * q.SR)
    w = rng.standard_normal(n)
    if rng.random() < 0.6:
        spec = np.fft.rfft(w); spec /= np.sqrt(np.arange(1, len(spec) + 1)); w = np.fft.irfft(spec, n)
    w = w / (np.abs(w).max() + 1e-9) * rng.uniform(0.005, 0.08)
    if rng.random() < 0.3:
        w = w + 0.01 * np.sin(2 * np.pi * rng.choice([50, 60]) * np.arange(n) / q.SR)
    return w.astype(np.float32)


def augment(audio, rng):
    """Mild, label-preserving: random gain and a little noise (classroom stand-in), sometimes nothing."""
    if rng.random() < 0.3:
        return audio
    a = audio * rng.uniform(0.3, 1.2)
    if rng.random() < 0.5:
        snr = rng.uniform(15, 30)
        ps = float(np.mean(a ** 2)) + 1e-12
        a = a + rng.standard_normal(len(a)).astype(np.float32) * np.sqrt(ps / 10 ** (snr / 10))
    return np.clip(a, -1, 1).astype(np.float32)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=q.DEFAULT_MODEL)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--train", nargs="+", default=["data/asr/me/train.csv:3", "data/asr/fleurs/train.csv:2", "data/asr/synth/train.csv:1"])
    ap.add_argument("--val", nargs="+", default=["data/asr/me/val.csv", "data/asr/synth/val.csv"])
    ap.add_argument("--fleurs-val", type=int, default=20, help="hold out this many data/asr/fleurs/train.csv clips as real-speech validation")
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--lora-r", type=int, default=16)
    ap.add_argument("--accum", type=int, default=8)
    ap.add_argument("--max-seconds", type=float, default=20)
    ap.add_argument("--device", default="mps")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--overwrite", action="store_true")
    ap.add_argument("--noise-frac", type=float, default=0.04, help="extra noise-only clips (empty target), as a fraction of train")
    ap.add_argument("--limit", type=int, default=0, help="debug: first N training clips")
    a = ap.parse_args()

    out = a.out if a.out.is_absolute() else ROOT / a.out
    if (out / "merged").exists() and not a.overwrite:
        sys.exit(f"{out}/merged exists; pass --overwrite or choose a new --out")
    if "huggingface" in str(out) or out.resolve() == Path(a.base).resolve():
        sys.exit("refusing to write into the base model")
    out.mkdir(parents=True, exist_ok=True)

    import torch
    from peft import LoraConfig, get_peft_model, set_peft_model_state_dict
    from safetensors.torch import load_file
    torch.manual_seed(a.seed)
    rng = np.random.default_rng(a.seed)

    print("data:")
    train, val = [], []
    for spec in a.train:
        rows, rep = load_manifest(spec, a.max_seconds)
        if spec.startswith("data/asr/fleurs/train.csv") and a.fleurs_val:
            random.Random(a.seed).shuffle(rows)
            for r in rows[: a.fleurs_val]:
                val.append({**r, "set": "fleurs/train-heldout"})
            rows = rows[a.fleurs_val:]
            print(f"    -> {a.fleurs_val} held out as real-speech validation, {len(rows)} train")
        train += rows * rep
    for spec in a.val:
        val += load_manifest(spec, a.max_seconds)[0]
    if a.noise_frac > 0 and train:  # "no speech" examples: room noise -> empty transcript (stops invented sentences)
        n_noise = int(len(train) * a.noise_frac)
        train += [{"set": "noise", "audio": noise_clip(rng), "ref": "", "target": ""} for _ in range(n_noise)]
        print(f"  + {n_noise} noise-only clips with an empty target")
    if a.limit:
        train = train[: a.limit]
    if not train or not val:
        sys.exit("no training or validation data")
    print(f"train {len(train)} examples/epoch, val {len(val)} clips")

    m = q.load(a.base, a.device, dtype=torch.float32)  # fp32 master weights: fp16 training on MPS is unstable
    cfg = LoraConfig(r=a.lora_r, lora_alpha=2 * a.lora_r, lora_dropout=0.05, target_modules=LORA_TARGETS, bias="none")
    peft_model = get_peft_model(m.model, cfg)
    peft_model.print_trainable_parameters()
    thinker = m.model.thinker if hasattr(m.model, "thinker") else peft_model.base_model.model.thinker
    log_path = out / "log.jsonl"

    start_epoch, best = 1, None
    if a.resume and log_path.exists():
        hist = [json.loads(l) for l in log_path.read_text().splitlines() if l.strip()]
        done = [h for h in hist if h.get("epoch", 0) > 0]
        if done:
            last = done[-1]["epoch"]
            set_peft_model_state_dict(peft_model, load_file(str(out / f"adapter-ep{last}" / "adapter_model.safetensors")))
            start_epoch = last + 1
        best = min(hist, key=lambda h: h["val"]["ALL"])
        print(f"resumed after epoch {start_epoch - 1}; best so far: epoch {best['epoch']} CER {best['val']['ALL']:.1%}")
    else:
        t = time.time()
        res, pairs = evaluate(m, val)
        best = {"epoch": 0, "val": res, "loss": None, "minutes": round((time.time() - t) / 60, 1)}
        log_path.write_text(json.dumps(best, ensure_ascii=False) + "\n")
        (out / "val-ep0.jsonl").write_text("\n".join(json.dumps({"ref": r, "hyp": h}, ensure_ascii=False) for r, h in pairs) + "\n")
        print(f"epoch 0 (untrained): val CER {res}")

    params = [p for p in peft_model.parameters() if p.requires_grad]
    opt = torch.optim.AdamW(params, lr=a.lr, weight_decay=0.0)
    total = len(train) * a.epochs // a.accum
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1.0, (s + 1) / max(1, total // 20)) * max(0.05, 1 - s / max(1, total)))

    for ep in range(start_epoch, a.epochs + 1):
        peft_model.train()
        order = rng.permutation(len(train))
        t, losses = time.time(), []
        opt.zero_grad()
        for i, idx in enumerate(order):
            row = dict(train[idx]); row["audio"] = augment(row["audio"], rng)
            batch = encode(m, row, a.device)
            loss = thinker(**batch).loss / a.accum
            loss.backward()
            losses.append(float(loss.detach()) * a.accum)
            if (i + 1) % a.accum == 0 or i + 1 == len(order):
                torch.nn.utils.clip_grad_norm_(params, 1.0)
                opt.step(); sched.step(); opt.zero_grad()
            if (i + 1) % 100 == 0:
                rate = (time.time() - t) / (i + 1)
                print(f"  ep{ep} {i + 1}/{len(order)} loss {np.mean(losses[-100:]):.3f}  ~{rate * (len(order) - i - 1) / 60:.0f} min left", flush=True)
        peft_model.save_pretrained(out / f"adapter-ep{ep}")
        res, pairs = evaluate(m, val)
        rec = {"epoch": ep, "val": res, "loss": round(float(np.mean(losses)), 4), "minutes": round((time.time() - t) / 60, 1)}
        with open(log_path, "a") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        (out / f"val-ep{ep}.jsonl").write_text("\n".join(json.dumps({"ref": r, "hyp": h}, ensure_ascii=False) for r, h in pairs) + "\n")
        print(f"epoch {ep}: loss {rec['loss']}  val CER {res}", flush=True)
        if res["ALL"] < best["val"]["ALL"]:
            best = rec

    if best["epoch"] == 0:
        print("No epoch beat the untrained model on validation: nothing merged. Keep using the base model.")
        return
    print(f"best: epoch {best['epoch']} val CER {best['val']['ALL']:.1%} (untrained {json.loads(log_path.read_text().splitlines()[0])['val']['ALL']:.1%}); merging")
    set_peft_model_state_dict(peft_model, load_file(str(out / f"adapter-ep{best['epoch']}" / "adapter_model.safetensors")))
    merged = peft_model.merge_and_unload()
    merged = merged.to(torch.bfloat16)
    merged.generation_config.temperature = None  # base config has temperature with do_sample=False: invalid on save
    merged.save_pretrained(out / "merged", safe_serialization=True)
    m.processor.save_pretrained(out / "merged")
    (out / "merged" / "KELA_FINETUNE.json").write_text(json.dumps({"base": a.base, "best": best, "train": a.train, "val": a.val,
                                                                  "lora_r": a.lora_r, "lr": a.lr, "epochs": a.epochs}, indent=2, ensure_ascii=False))
    print(f"saved {out / 'merged'}  ->  QWEN_ASR_MODEL={out.relative_to(ROOT) / 'merged'} npm run serve:qwen-asr")


if __name__ == "__main__":
    main()
