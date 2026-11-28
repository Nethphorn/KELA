#!/usr/bin/env python3
"""Fine-tune Darayut/Omnilingual-ASR-Khm on your own recordings (e.g. children answering KELA's questions).

    .venv-speech/bin/python speech/finetune_asr.py --train data/asr/train.csv --val data/asr/val.csv --out models/khm-asr-ft

    # synthetic lesson/chat speech + some real speech, refusing any checkpoint that is worse on held-out real speech
    .venv-speech/bin/python speech/finetune_asr.py --train data/asr/synth/train.csv data/asr/fleurs/train.csv \
        --val data/asr/synth/val.csv --guard data/asr/fleurs/guard.csv --out models/khm-asr-ft

CSV columns are the same as scripts/eval-asr.mjs: audio_path,reference_text (others ignored); paths are relative to
the CSV. Any audio format ffmpeg reads works. Clips longer than 20 s are skipped.

Keep the eval set from docs/SPEECH_MODELS.md OUT of --train and --val, or the numbers you report will be meaningless.
Split by speaker, not by clip, so the validation CER tells you about children the model has not heard.

Defaults follow the upstream code-switch fine-tune (configs/codeswitch_finetune.yaml): head lr 1e-5, encoder lr 1e-6,
frozen conv feature extractor, self-conditioned CTC loss. The best epoch by validation CER is written to --out
(model.safetensors + config.json + vocab.json); point the speech server at it with STT_CHECKPOINT=<out>.

Hardware: a 300M encoder trains on an M2 with --device mps, slowly (budget roughly an hour per 1-2 h of audio per
epoch). A CUDA GPU is much faster: run the same command there with --device cuda.
"""
import argparse, csv, json, random, re, shutil, time
from pathlib import Path

import khm_asr
import torch
from jiwer import cer
from safetensors.torch import save_file
from torch.nn.utils import clip_grad_norm_


PUNCT = re.compile(r"[?？!！។៕,，.:;\"'“”()\[\]{}…–—\s]+")


def norm(text):
    """CER is measured on the letters only: punctuation and spacing are not what a child said."""
    return PUNCT.sub("", text)


def read_manifest(path, tokenizer):
    base = Path(path).parent
    rows = []
    with open(path, newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            audio = khm_asr.read_audio(base / r["audio_path"])
            text = r["reference_text"].strip()
            if not text or not 0.3 * khm_asr.SAMPLE_RATE <= len(audio) <= khm_asr.CHUNK_SECONDS * khm_asr.SAMPLE_RATE:
                continue
            rows.append((torch.from_numpy(audio), text, tokenizer.encode(text)))
    print(f"{path}: {len(rows)} clips, {sum(len(a) for a, _, _ in rows) / khm_asr.SAMPLE_RATE / 60:.1f} min")
    return rows


def batches(rows, max_seconds, shuffle):
    """Length-bucketed batches with a total-audio budget, as upstream does."""
    order = sorted(range(len(rows)), key=lambda i: len(rows[i][0]))
    out, cur = [], []
    for i in order:
        if cur and (len(cur) + 1) * len(rows[i][0]) > max_seconds * khm_asr.SAMPLE_RATE:
            out.append(cur); cur = []
        cur.append(i)
    if cur:
        out.append(cur)
    if shuffle:
        random.shuffle(out)
    return out


def collate(rows, idx, device):
    audio = [rows[i][0] for i in idx]
    targets = [torch.tensor(rows[i][2]) for i in idx]
    wav = torch.nn.utils.rnn.pad_sequence(audio, batch_first=True).to(device)
    lens = torch.tensor([len(a) for a in audio], device=device)
    khm_asr.normalize_audio_(wav, lens)
    return wav, lens, torch.nn.utils.rnn.pad_sequence(targets, batch_first=True).to(device), torch.tensor([len(t) for t in targets], device=device)


def evaluate(model, tokenizer, rows):
    model.eval()
    with torch.no_grad():
        hyps = [khm_asr.transcribe(model, tokenizer, a.numpy()) for a, _, _ in rows]
    model.train()
    return cer([norm(t) for _, t, _ in rows], [norm(h) or "-" for h in hyps]), list(zip([t for _, t, _ in rows[:3]], hyps[:3]))


def save(model, config, vocab_path, out):
    out.mkdir(parents=True, exist_ok=True)
    save_file({k: v.detach().cpu().contiguous() for k, v in model.state_dict().items()}, str(out / "model.safetensors"))
    (out / "config.json").write_text(json.dumps(config, indent=2))
    shutil.copy(vocab_path, out / "vocab.json")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--train", required=True, nargs="+", help="one or more CSVs; they are mixed")
    ap.add_argument("--val", required=True)
    ap.add_argument("--guard", default=None, help="held-out REAL speech: a checkpoint worse here than the base model is never saved")
    ap.add_argument("--guard-tolerance", type=float, default=0.005, help="allowed guard CER increase (0.005 = 0.5 points)")
    ap.add_argument("--out", default="models/khm-asr-ft")
    ap.add_argument("--base", default=khm_asr.DEFAULT_REPO, help="HF repo id or local dir to start from")
    ap.add_argument("--device", default="mps" if torch.backends.mps.is_available() else "cpu")
    ap.add_argument("--epochs", type=int, default=10)
    ap.add_argument("--lr", type=float, default=1e-5)
    ap.add_argument("--encoder-lr", type=float, default=1e-6)
    ap.add_argument("--freeze-bottom-layers", type=int, default=12, help="fewer trainable layers = faster, less overfitting on small data")
    ap.add_argument("--batch-seconds", type=float, default=60.0)
    ap.add_argument("--grad-accum", type=int, default=2)
    ap.add_argument("--seed", type=int, default=1234)
    a = ap.parse_args()
    random.seed(a.seed); torch.manual_seed(a.seed)
    device = torch.device(a.device)

    model, tokenizer, config = khm_asr.load(a.base, device, train=True)
    if a.freeze_bottom_layers:
        model.freeze_bottom_layers(a.freeze_bottom_layers)
    train = [r for path in a.train for r in read_manifest(path, tokenizer)]
    val = read_manifest(a.val, tokenizer)
    guard = read_manifest(a.guard, tokenizer) if a.guard else None
    if not train or not val:
        raise SystemExit("need at least one usable clip in both --train and --val")

    encoder = [p for n, p in model.named_parameters() if p.requires_grad and n.startswith("encoder")]
    head = [p for n, p in model.named_parameters() if p.requires_grad and not n.startswith("encoder")]
    opt = torch.optim.AdamW([{"params": encoder, "lr": a.encoder_lr}, {"params": head, "lr": a.lr}], weight_decay=0.01)
    vocab_path = Path(a.base) / "vocab.json" if Path(a.base).is_dir() else __import__("huggingface_hub").hf_hub_download(a.base, "vocab.json")

    best, _ = evaluate(model, tokenizer, val)
    guard_base = evaluate(model, tokenizer, guard)[0] if guard else None
    print(f"baseline val CER {best:.2%}" + (f"  guard (real speech) CER {guard_base:.2%}" if guard else ""), flush=True)
    out = Path(a.out)
    for epoch in range(1, a.epochs + 1):
        t0, total, n = time.time(), 0.0, 0
        for step, idx in enumerate(batches(train, a.batch_seconds, shuffle=True), 1):
            wav, lens, targets, target_lens = collate(train, idx, device)
            logits, frame_lens = model(wav, lens)
            loss = model.ctc_loss(logits, frame_lens, targets, target_lens)
            aux = [m for m in model.intermediate_logits() if m.requires_grad]
            if aux:
                loss = loss + config["self_cond_weight"] * sum(model.ctc_loss(m, frame_lens, targets, target_lens) for m in aux) / len(aux)
            if not torch.isfinite(loss):
                opt.zero_grad(set_to_none=True); continue
            (loss / a.grad_accum).backward()
            if step % a.grad_accum == 0:
                clip_grad_norm_(model.trainable_parameters(), 5.0); opt.step(); opt.zero_grad(set_to_none=True)
                if device.type == "mps":
                    torch.mps.empty_cache()  # MPS's cache otherwise grows each step until a 16 GB Mac swaps
            total, n = total + loss.item(), n + 1
            if step % 50 == 0:
                print(f"  step {step}: loss {total / n:.3f}  ({time.time() - t0:.0f}s)", flush=True)
        val_cer, samples = evaluate(model, tokenizer, val)
        guard_cer = evaluate(model, tokenizer, guard)[0] if guard else None
        print(f"epoch {epoch}: loss {total / max(n, 1):.3f}  val CER {val_cer:.2%}" + (f"  guard CER {guard_cer:.2%}" if guard else "") + f"  ({time.time() - t0:.0f}s)", flush=True)
        for ref, hyp in samples:
            print(f"   ref {ref}\n   hyp {hyp}")
        if guard and guard_cer > guard_base + a.guard_tolerance:
            print(f"   not saved: real-speech CER rose from {guard_base:.2%} to {guard_cer:.2%}")
            continue
        if val_cer < best:
            best = val_cer
            save(model, config, vocab_path, out)
            print(f"   saved -> {out}")
    if not out.exists():
        print("no epoch beat the base model's validation CER; nothing saved. Keep using the base model.")
    else:
        print(f"best val CER {best:.2%}. Use it with: STT_CHECKPOINT={out}")


if __name__ == "__main__":
    main()
