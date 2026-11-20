"""LoRA fine-tune a small instruction-tuned Gemma on KELA's tutoring examples.

    python train_lora.py --dry-run                      # validate data, no GPU / torch needed
    python train_lora.py --base-model google/gemma-4-E2B-it --out out/kela-lora

Only the LoRA adapter is trained (a few tens of MB). The loss is computed on the tutor's reply only.
The base model id is a parameter: use whichever small instruction-tuned Gemma you have licence
access to (e.g. google/gemma-3-1b-it for a 1B text-only model, or a Gemma 4 E2B/E4B).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

from common import DATA_DIR, fold_system, read_jsonl, validate_example


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def check_data(train: list[dict], val: list[dict], test: list[dict]) -> None:
    bad = [(ex["id"], p) for ex in train + val + test for p in validate_example(ex)]
    if bad:
        sys.exit("Invalid examples:\n" + "\n".join(f"  {i}: {p}" for i, p in bad[:20]))
    train_q = {ex["question_id"] for ex in train if ex["question_id"]}
    leak = [ex["id"] for ex in test if ex["question_id"] in train_q]
    if leak:
        sys.exit(f"{len(leak)} test examples use questions that are also in train - evaluation would be contaminated")


def build_tokenizer_fn(tokenizer, max_len: int):
    """Tokenise one example; labels are -100 everywhere except the assistant reply."""
    def render(messages, **kw):
        try:
            return tokenizer.apply_chat_template(messages, tokenize=False, **kw)
        except Exception:  # templates without a system role
            return tokenizer.apply_chat_template(fold_system(messages), tokenize=False, **kw)

    def encode(ex: dict) -> dict:
        msgs = ex["messages"]
        prompt = render(msgs[:-1], add_generation_prompt=True)
        full = render(msgs)
        if not full.startswith(prompt):  # template quirk: fall back to appending the reply + EOS
            full = prompt + msgs[-1]["content"] + (tokenizer.eos_token or "")
        prompt_ids = tokenizer(prompt, add_special_tokens=False)["input_ids"]
        ids = tokenizer(full, add_special_tokens=False)["input_ids"][:max_len]
        labels = ([-100] * len(prompt_ids) + ids[len(prompt_ids):])[: len(ids)]
        if all(label == -100 for label in labels):
            raise ValueError(f"{ex['id']}: prompt is longer than --max-len ({max_len}); the reply was truncated away")
        return {"input_ids": ids, "labels": labels, "attention_mask": [1] * len(ids)}

    return encode


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base-model", default="google/gemma-4-E2B-it", help="HF id of a small instruction-tuned Gemma")
    ap.add_argument("--train", type=Path, default=DATA_DIR / "train.jsonl")
    ap.add_argument("--val", type=Path, default=DATA_DIR / "val.jsonl")
    ap.add_argument("--test", type=Path, default=DATA_DIR / "test.jsonl")
    ap.add_argument("--out", type=Path, default=Path("out/kela-lora"))
    ap.add_argument("--epochs", type=float, default=3)
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--rank", type=int, default=16)
    ap.add_argument("--alpha", type=int, default=32)
    ap.add_argument("--dropout", type=float, default=0.05)
    ap.add_argument("--batch-size", type=int, default=4)
    ap.add_argument("--grad-accum", type=int, default=4)
    ap.add_argument("--max-len", type=int, default=2048, help="Khmer is token-hungry; raise this if examples are truncated")
    ap.add_argument("--4bit", dest="four_bit", action="store_true", help="QLoRA: load the base model in 4-bit")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--dry-run", action="store_true", help="validate the data and print statistics, then exit")
    args = ap.parse_args()

    train, val, test = read_jsonl(args.train), read_jsonl(args.val), read_jsonl(args.test)
    check_data(train, val, test)
    print(f"train {len(train)} · val {len(val)} · test {len(test)} (test questions never appear in train)")
    print("train tasks:", dict(Counter(ex["task"] for ex in train)))
    print("train languages:", dict(Counter(ex["lang"] for ex in train)))
    if args.dry_run:
        print("dry run OK - nothing was trained")
        return

    import torch
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
    from transformers import AutoModelForCausalLM, AutoTokenizer, Trainer, TrainingArguments, set_seed

    set_seed(args.seed)
    tokenizer = AutoTokenizer.from_pretrained(args.base_model)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token
    encode = build_tokenizer_fn(tokenizer, args.max_len)
    train_enc = [encode(ex) for ex in train]
    val_enc = [encode(ex) for ex in val]
    longest = max(len(e["input_ids"]) for e in train_enc)
    print(f"longest training example: {longest} tokens")

    kwargs = {"torch_dtype": torch.bfloat16}
    if args.four_bit:
        from transformers import BitsAndBytesConfig
        kwargs["quantization_config"] = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.bfloat16)
    model = AutoModelForCausalLM.from_pretrained(args.base_model, device_map="auto", **kwargs)
    model.config.use_cache = False
    if args.four_bit:
        model = prepare_model_for_kbit_training(model)
    model.gradient_checkpointing_enable()
    model.enable_input_require_grads()

    lora = dict(r=args.rank, lora_alpha=args.alpha, lora_dropout=args.dropout, task_type="CAUSAL_LM",
                target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"])
    try:  # keep any vision/audio towers of multimodal Gemma variants frozen
        model = get_peft_model(model, LoraConfig(**lora, exclude_modules=r".*(vision|audio|multi_modal).*"))
    except TypeError:
        model = get_peft_model(model, LoraConfig(**lora))
    model.print_trainable_parameters()

    def collate(batch):
        width = max(len(b["input_ids"]) for b in batch)
        pad = lambda seq, v: seq + [v] * (width - len(seq))  # noqa: E731
        return {
            "input_ids": torch.tensor([pad(b["input_ids"], tokenizer.pad_token_id) for b in batch]),
            "attention_mask": torch.tensor([pad(b["attention_mask"], 0) for b in batch]),
            "labels": torch.tensor([pad(b["labels"], -100) for b in batch]),
        }

    targs = TrainingArguments(
        output_dir=str(args.out / "checkpoints"), num_train_epochs=args.epochs, learning_rate=args.lr,
        per_device_train_batch_size=args.batch_size, per_device_eval_batch_size=args.batch_size,
        gradient_accumulation_steps=args.grad_accum, lr_scheduler_type="cosine", warmup_ratio=0.03,
        bf16=True, logging_steps=10, eval_strategy="epoch", save_strategy="epoch", save_total_limit=2,
        load_best_model_at_end=True, metric_for_best_model="eval_loss", greater_is_better=False,
        report_to="none", remove_unused_columns=False, seed=args.seed,
    )
    trainer = Trainer(model=model, args=targs, train_dataset=train_enc, eval_dataset=val_enc, data_collator=collate)
    trainer.train()

    args.out.mkdir(parents=True, exist_ok=True)
    model.save_pretrained(args.out / "adapter")
    tokenizer.save_pretrained(args.out / "adapter")
    (args.out / "training_config.json").write_text(json.dumps({
        "base_model": args.base_model, "args": {k: str(v) for k, v in vars(args).items()},
        "data_sha256": {"train": sha256(args.train), "val": sha256(args.val), "test": sha256(args.test)},
        "eval_loss": trainer.evaluate().get("eval_loss"),
    }, indent=2))
    print(f"saved adapter to {args.out / 'adapter'}")


if __name__ == "__main__":
    main()
