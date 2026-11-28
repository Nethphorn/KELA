#!/usr/bin/env python3
"""Continue fine-tuning KELA's Khmer CTC recogniser from the CURRENT checkpoint, with the controls a long run needs.

    .venv-speech/bin/python speech/finetune_asr_v2.py \\
        --train datasets/khmer-asr/train/manifest.jsonl:3 data/asr/fleurs/train.csv:1 \\
        --val datasets/khmer-asr/validation/manifest.jsonl \\
        --guard data/asr/fleurs/guard.csv \\
        --out models/khm-asr-ft-v2 --device mps

    # resume an interrupted run (model, optimiser, scheduler, RNG and step are restored)
    .venv-speech/bin/python speech/finetune_asr_v2.py ... --resume

What changed from speech/finetune_asr.py (kept as-is for reproducing the current checkpoint):
  * starts from models/khm-asr-ft (the production checkpoint) by default, and REFUSES to write into it
  * manifests can be weighted ("path:3" = seen 3x per epoch) so scarce children's speech is not drowned out
  * on-the-fly mild augmentation (speech/asr_augment.py), off for validation/guard
  * tri-stage LR schedule (warm-up / hold / decay, as upstream configs/codeswitch_finetune.yaml)
  * evaluation every --eval-every optimiser steps: validation CTC loss + CER, guard CER
  * best checkpoint by validation CER (asr_text policy), never one that is worse on real held-out speech (--guard)
  * early stopping (--patience evaluations without improvement) and overfitting detection (train loss falling while
    validation loss rises for --overfit-evals evaluations in a row)
  * resumable: <out>/last/ holds everything needed to continue; <out>/best/ holds the deployable checkpoint
  * history.jsonl + run_config.json (with sha256 of the starting weights) for reproducibility
  * bf16 autocast on CUDA (--amp); fp32 on MPS/CPU where autocast for this model is not reliable

Which parameters train (--train-mode):
  head   CTC head + self-conditioning feedback only (fast, safest with < 1 h of new data)
  top    + the top transformer layers (--freeze-bottom-layers N freezes the lowest N of 24; default 18 = top 6,
         which is what the current checkpoint was trained with)
  full   all 24 layers + frontend projection (only with many hours of data and a CUDA GPU)
The conv feature extractor always stays frozen (as upstream). LoRA: not available - the encoder is fairseq2 0.8.1
modules, not Hugging Face transformers, so PEFT cannot wrap it and fairseq2 0.8.1 ships no LoRA. Partial fine-tuning
gives the same "few trainable parameters" benefit here.
"""
from __future__ import annotations

import argparse, csv, hashlib, json, math, random, shutil, sys, time
from pathlib import Path

import numpy as np
import torch
from safetensors.torch import load_file, save_file

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import asr_text  # noqa: E402
import khm_asr  # noqa: E402
from asr_augment import AugmentConfig, Augmenter  # noqa: E402

ROOT = HERE.parent
SR = khm_asr.SAMPLE_RATE
PRODUCTION = (ROOT / "models/khm-asr-ft").resolve()


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 24), b""):
            h.update(b)
    return h.hexdigest()


def read_rows(spec: str, tok) -> tuple[list, int]:
    path, weight = spec, 1
    if not Path(spec).exists() and ":" in spec:
        path, w = spec.rsplit(":", 1)
        weight = int(w)
    p = Path(path)
    if p.suffix == ".jsonl":
        items = [json.loads(l) for l in p.read_text().splitlines() if l.strip()]
        items = [(it["audio_filepath"], it["text"]) for it in items]
    else:
        with open(p, newline="", encoding="utf-8") as f:
            items = [(r["audio_path"], r["reference_text"]) for r in csv.DictReader(f)]
    rows, skipped = [], 0
    for rel, text in items:
        text = asr_text.clean(text)
        audio = khm_asr.read_audio(p.parent / rel)
        ids = tok.encode(text)
        if not text or tok.unk_id in ids or not 0.3 * SR <= len(audio) <= khm_asr.CHUNK_SECONDS * SR or len(ids) >= len(audio) / 320:
            skipped += 1; continue
        rows.append(((np.clip(audio, -1, 1) * 32767).astype(np.int16), text, ids))  # int16 in RAM: half the memory
    print(f"{path}: {len(rows)} clips x{weight}, {sum(len(a) for a, _, _ in rows) / SR / 60:.1f} min, {skipped} skipped", flush=True)
    return rows, weight


def batches(lengths: list[int], max_seconds: float, rng: random.Random) -> list[list[int]]:
    order = sorted(range(len(lengths)), key=lambda i: (lengths[i], rng.random()))
    out, cur = [], []
    for i in order:
        if cur and (len(cur) + 1) * lengths[i] > max_seconds * SR:
            out.append(cur); cur = []
        cur.append(i)
    if cur:
        out.append(cur)
    rng.shuffle(out)
    return out


def collate(audios, ids, device):
    wav = torch.nn.utils.rnn.pad_sequence([torch.from_numpy(a) for a in audios], batch_first=True).to(device)
    lens = torch.tensor([len(a) for a in audios], device=device)
    khm_asr.normalize_audio_(wav, lens)
    tg = torch.nn.utils.rnn.pad_sequence([torch.tensor(i) for i in ids], batch_first=True).to(device)
    return wav, lens, tg, torch.tensor([len(i) for i in ids], device=device)


def tri_stage(step: int, total: int, warmup: int, hold_frac=0.1, decay_frac=0.7, final=0.05) -> float:
    if step < warmup:
        return (step + 1) / warmup
    hold_end = warmup + int(hold_frac * total)
    if step < hold_end:
        return 1.0
    decay = max(1, int(decay_frac * total))
    k = min(1.0, (step - hold_end) / decay)
    return math.exp(math.log(final) * k)


@torch.no_grad()
def evaluate(model, tok, rows, device, max_seconds=60.0):
    """(CTC loss per token, CER, sample pairs) on unaugmented audio, eval mode."""
    model.eval()
    hyps, loss_sum, n_tok = [], 0.0, 0
    rng = random.Random(0)
    for idx in batches([len(a) for a, _, _ in rows], max_seconds, rng):
        audios = [rows[i][0].astype(np.float32) / 32767 for i in idx]
        wav, lens, tg, tl = collate(audios, [rows[i][2] for i in idx], device)
        logits, fl = model(wav, lens)
        loss_sum += model.ctc_loss(logits, fl, tg, tl).item() * int(tl.sum()); n_tok += int(tl.sum())
        for j, seq in zip(idx, model.greedy_decode(logits, fl)):
            hyps.append((j, tok.decode(seq).strip()))
    model.train()
    hyps = [h for _, h in sorted(hyps)]
    refs = [t for _, t, _ in rows]
    return loss_sum / max(n_tok, 1), asr_text.cer(refs, hyps), list(zip(refs[:3], hyps[:3]))


def set_trainable(model, mode: str, freeze_bottom: int):
    for p in model.parameters():
        p.requires_grad_(False)
    for n, p in model.named_parameters():
        if n.startswith(("ctc_head", "self_cond")):
            p.requires_grad_(True)
        elif mode in ("top", "full") and n.startswith(("encoder.", "encoder_frontend.")) and "feature_extractor" not in n:
            p.requires_grad_(True)
    if mode == "top":
        model.freeze_bottom_layers(freeze_bottom)
        for n, p in model.named_parameters():  # frontend projections below frozen layers stay frozen in "top" mode
            if n.startswith("encoder_frontend."):
                p.requires_grad_(False)
    n_train = sum(p.numel() for p in model.parameters() if p.requires_grad)
    print(f"train mode {mode}: {n_train / 1e6:.1f}M of {sum(p.numel() for p in model.parameters()) / 1e6:.1f}M parameters trainable", flush=True)


def save_model(model, config, vocab: Path, out: Path):
    tmp = out.with_name(out.name + ".tmp")
    tmp.mkdir(parents=True, exist_ok=True)
    save_file({k: v.detach().cpu().contiguous() for k, v in model.state_dict().items()}, str(tmp / "model.safetensors"))
    (tmp / "config.json").write_text(json.dumps({**config, "gradient_checkpointing": False}, indent=2))
    shutil.copy(vocab, tmp / "vocab.json")
    if out.exists():
        shutil.rmtree(out)
    tmp.rename(out)  # atomic-ish: a crash never leaves a half-written best/


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--train", nargs="+", required=True, help="manifest[:weight] ...")
    ap.add_argument("--val", required=True)
    ap.add_argument("--guard", default=None, help="held-out REAL speech; a checkpoint worse here than the start is never 'best'")
    ap.add_argument("--guard-tolerance", type=float, default=0.003)
    ap.add_argument("--init", default=str(PRODUCTION))
    ap.add_argument("--out", type=Path, default=ROOT / "models/khm-asr-ft-v2")
    ap.add_argument("--device", default="mps" if torch.backends.mps.is_available() else "cpu")
    ap.add_argument("--train-mode", choices=["head", "top", "full"], default="top")
    ap.add_argument("--freeze-bottom-layers", type=int, default=18)
    ap.add_argument("--lr", type=float, default=5e-6, help="head / self-cond lr (half the upstream 1e-5: we continue a fine-tune)")
    ap.add_argument("--encoder-lr", type=float, default=5e-7)
    ap.add_argument("--weight-decay", type=float, default=0.01)
    ap.add_argument("--epochs", type=int, default=10)
    ap.add_argument("--max-steps", type=int, default=0, help="stop after this many optimiser steps (0 = epochs decide)")
    ap.add_argument("--warmup", type=int, default=100)
    ap.add_argument("--batch-seconds", type=float, default=60.0)
    ap.add_argument("--grad-accum", type=int, default=2)
    ap.add_argument("--clip", type=float, default=5.0)
    ap.add_argument("--eval-every", type=int, default=200, help="optimiser steps; also evaluated at every epoch end")
    ap.add_argument("--patience", type=int, default=4)
    ap.add_argument("--overfit-evals", type=int, default=3)
    ap.add_argument("--no-augment", action="store_true")
    ap.add_argument("--noise-dir", default=None)
    ap.add_argument("--amp", action="store_true", help="bf16 autocast (CUDA only)")
    ap.add_argument("--no-grad-ckpt", action="store_true")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--seed", type=int, default=1234)
    a = ap.parse_args()

    out = a.out.resolve()
    if out == PRODUCTION or PRODUCTION in out.parents:
        raise SystemExit(f"refusing to write into the production checkpoint {PRODUCTION}; pick another --out")
    random.seed(a.seed); np.random.seed(a.seed); torch.manual_seed(a.seed)
    device = torch.device(a.device)
    init = Path(a.init)
    model, tok, config = khm_asr.load(a.init, device, train=not a.no_grad_ckpt)
    model.train()
    set_trainable(model, a.train_mode, a.freeze_bottom_layers)
    vocab = init / "vocab.json" if init.is_dir() else Path(__import__("huggingface_hub").hf_hub_download(a.init, "vocab.json"))

    train, weights = [], []
    for spec in a.train:
        rows, w = read_rows(spec, tok)
        train += rows; weights += [w] * len(rows)
    val, _ = read_rows(a.val, tok)
    guard = read_rows(a.guard, tok)[0] if a.guard else None
    if not train or not val:
        raise SystemExit("need usable clips in --train and --val")
    pool = [i for i, w in enumerate(weights) for _ in range(w)]
    aug = None if a.no_augment else Augmenter(AugmentConfig(), a.noise_dir,
                                              babble_pool=[train[i][0].astype(np.float32) / 32767 for i in random.sample(range(len(train)), min(50, len(train)))], seed=a.seed)

    enc = [p for n, p in model.named_parameters() if p.requires_grad and n.startswith("encoder")]
    head = [p for n, p in model.named_parameters() if p.requires_grad and not n.startswith("encoder")]
    opt = torch.optim.AdamW([{"params": enc, "lr": a.encoder_lr}, {"params": head, "lr": a.lr}], weight_decay=a.weight_decay)
    base_lrs = [a.encoder_lr, a.lr]
    steps_per_epoch = max(1, len(batches([len(train[i][0]) for i in pool], a.batch_seconds, random.Random(0))) // a.grad_accum)
    total = a.max_steps or steps_per_epoch * a.epochs

    out.mkdir(parents=True, exist_ok=True)
    state = {"step": 0, "epoch": 0, "best_cer": None, "bad_evals": 0, "overfit_run": 0, "history": []}
    if a.resume and (out / "last" / "state.pt").exists():
        ck = torch.load(out / "last" / "state.pt", map_location="cpu", weights_only=False)
        model.load_state_dict(load_file(str(out / "last" / "model.safetensors")))
        opt.load_state_dict(ck["opt"]); state = ck["state"]
        random.setstate(ck["py_rng"]); np.random.set_state(ck["np_rng"]); torch.set_rng_state(ck["torch_rng"])
        print(f"resumed at step {state['step']} (epoch {state['epoch']})", flush=True)
    else:
        (out / "run_config.json").write_text(json.dumps({
            "args": {k: str(v) for k, v in vars(a).items()}, "init": a.init,
            "init_sha256": sha256(init / "model.safetensors") if init.is_dir() else a.init,
            "text_policy": asr_text.POLICY_VERSION, "steps_per_epoch": steps_per_epoch, "total_steps": total,
            "train_clips": len(train), "train_minutes": round(sum(len(r[0]) for r in train) / SR / 60, 1), "val_clips": len(val),
            "guard_clips": len(guard) if guard else 0, "torch": torch.__version__, "device": a.device}, indent=2))

    if state["best_cer"] is None:
        vl, vc, _ = evaluate(model, tok, val, device)
        gc = evaluate(model, tok, guard, device)[1] if guard else None
        state.update(best_cer=vc, init_val_cer=vc, init_val_loss=vl, init_guard_cer=gc)
        print(f"start: val loss {vl:.3f} CER {vc:.2%}" + (f"  guard CER {gc:.2%}" if guard else ""), flush=True)

    def checkpoint_last():
        save_model(model, config, vocab, out / "last")
        torch.save({"opt": opt.state_dict(), "state": state, "py_rng": random.getstate(), "np_rng": np.random.get_state(),
                    "torch_rng": torch.get_rng_state()}, out / "last" / "state.pt")

    def run_eval(train_loss):
        vl, vc, samples = evaluate(model, tok, val, device)
        gc = evaluate(model, tok, guard, device)[1] if guard else None
        h = {"step": state["step"], "epoch": state["epoch"], "train_loss": round(train_loss, 4), "val_loss": round(vl, 4),
             "val_cer": round(vc, 4), "guard_cer": round(gc, 4) if gc is not None else None, "lr": [g["lr"] for g in opt.param_groups], "time": time.time()}
        prev = state["history"][-1] if state["history"] else None
        state["history"].append(h)
        with open(out / "history.jsonl", "a") as f:
            f.write(json.dumps(h) + "\n")
        guard_ok = gc is None or gc <= state["init_guard_cer"] + a.guard_tolerance
        improved = vc < state["best_cer"] - 1e-4
        msg = f"step {h['step']} ep {h['epoch']}: train {train_loss:.3f}  val loss {vl:.3f}  val CER {vc:.2%}" + (f"  guard {gc:.2%}" if gc is not None else "")
        if improved and guard_ok:
            state["best_cer"], state["bad_evals"] = vc, 0
            save_model(model, config, vocab, out / "best")
            (out / "best" / "selection.json").write_text(json.dumps({**h, "init_val_cer": state["init_val_cer"], "init_guard_cer": state["init_guard_cer"]}, indent=2))
            msg += "  -> best"
        else:
            state["bad_evals"] += 1
            if improved and not guard_ok:
                msg += f"  (better on val but real-speech guard rose {state['init_guard_cer']:.2%} -> {gc:.2%}: not kept)"
        if prev and train_loss < prev["train_loss"] and vl > prev["val_loss"]:
            state["overfit_run"] += 1
        else:
            state["overfit_run"] = 0
        print(msg, flush=True)
        for r, hy in samples[:2]:
            print(f"    ref {r}\n    hyp {hy}", flush=True)
        checkpoint_last()

    stop = None
    while state["epoch"] < a.epochs and not stop:
        rng = random.Random(a.seed + state["epoch"])
        plan = batches([len(train[i][0]) for i in pool], a.batch_seconds, rng)
        skip = state.get("micro_in_epoch", 0)
        opt.zero_grad(set_to_none=True)  # no half-accumulated gradient crosses an epoch boundary
        t0, run_loss, run_n = time.time(), 0.0, 0
        for mi, bidx in enumerate(plan):
            if mi < skip:
                continue  # resuming mid-epoch: same plan (same seed), skip what was done
            idx = [pool[i] for i in bidx]
            audios = [train[i][0].astype(np.float32) / 32767 for i in idx]
            if aug:
                audios = [aug(x) for x in audios]
            wav, lens, tg, tl = collate(audios, [train[i][2] for i in idx], device)
            with torch.autocast("cuda", dtype=torch.bfloat16, enabled=a.amp and device.type == "cuda"):
                logits, fl = model(wav, lens)
                loss = model.ctc_loss(logits, fl, tg, tl)
                aux = [m for m in model.intermediate_logits() if m.requires_grad]
                if aux:
                    loss = loss + config["self_cond_weight"] * sum(model.ctc_loss(m, fl, tg, tl) for m in aux) / len(aux)
            if not torch.isfinite(loss):
                opt.zero_grad(set_to_none=True); continue
            (loss / a.grad_accum).backward()
            run_loss, run_n = run_loss + loss.item(), run_n + 1
            state["micro_in_epoch"] = mi + 1
            if (mi + 1) % a.grad_accum:
                continue
            scale = tri_stage(state["step"], total, a.warmup)
            for g, lr in zip(opt.param_groups, base_lrs):
                g["lr"] = lr * scale
            torch.nn.utils.clip_grad_norm_([p for p in model.parameters() if p.requires_grad], a.clip)
            opt.step(); opt.zero_grad(set_to_none=True)
            state["step"] += 1
            if device.type == "mps":
                torch.mps.empty_cache()
            if state["step"] % 25 == 0:
                print(f"  step {state['step']}/{total}  loss {run_loss / run_n:.3f}  ({time.time() - t0:.0f}s)", flush=True)
            if state["step"] % a.eval_every == 0:
                run_eval(run_loss / max(run_n, 1)); run_loss, run_n = 0.0, 0
                if state["bad_evals"] >= a.patience:
                    stop = f"early stop: no validation improvement in {a.patience} evaluations"; break
                if state["overfit_run"] >= a.overfit_evals:
                    stop = f"overfitting: train loss fell while validation loss rose {a.overfit_evals} evaluations in a row"; break
            if a.max_steps and state["step"] >= a.max_steps:
                stop = f"reached --max-steps {a.max_steps}"; break
        if not stop:
            state["epoch"] += 1; state["micro_in_epoch"] = 0
            run_eval(run_loss / max(run_n, 1))
            if state["bad_evals"] >= a.patience:
                stop = f"early stop: no validation improvement in {a.patience} evaluations"
    print(stop or "finished all epochs", flush=True)
    if (out / "best").exists():
        print(f"best val CER {state['best_cer']:.2%} (start {state['init_val_cer']:.2%}) -> {out / 'best'}\n"
              f"NOT deployed. Evaluate it against the current model first (speech/asr_eval.py + speech/asr_report.py --gate).")
    else:
        print("no evaluation beat the starting checkpoint; keep using the current model.")


if __name__ == "__main__":
    main()
