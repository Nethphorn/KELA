"""Compare the original Gemma with the fine-tuned one on questions neither has seen.

    # 1) generate replies with each model (GPU), score them
    python evaluate.py --base-model google/gemma-4-E2B-it --adapter out/kela-lora/adapter

    # 2) or score replies you generated elsewhere (e.g. from an Ollama/vLLM server)
    python evaluate.py --replies base=out/base.jsonl --replies tuned=out/tuned.jsonl

    # sanity checks for the scorer itself (no model needed)
    python evaluate.py --gold          # the dataset's own targets: should pass almost everything
    python evaluate.py --naive         # a tutor that just blurts the answer: should fail the leak check

Outputs: out/eval_summary.json, and out/side_by_side.csv for a Khmer-speaking teacher to rate.
Automatic checks are proxies (language, length, a closing question, no answer leak, no personal-data
requests). They do NOT prove the maths or the Khmer is good: the teacher columns are the real test.
"""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

from common import DATA_DIR, fold_system, read_jsonl, score_reply, summarise, write_jsonl


def generate(base_model: str, adapter: str | None, examples: list[dict], max_new_tokens: int) -> list[str]:
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer

    tok = AutoTokenizer.from_pretrained(adapter or base_model)
    model = AutoModelForCausalLM.from_pretrained(base_model, torch_dtype=torch.bfloat16, device_map="auto")
    if adapter:
        from peft import PeftModel
        model = PeftModel.from_pretrained(model, adapter)
    model.eval()
    replies = []
    for ex in examples:
        msgs = ex["messages"][:-1]
        try:
            text = tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
        except Exception:
            text = tok.apply_chat_template(fold_system(msgs), tokenize=False, add_generation_prompt=True)
        ids = tok(text, return_tensors="pt", add_special_tokens=False).to(model.device)
        with torch.no_grad():  # greedy: the comparison should not depend on sampling luck
            out = model.generate(**ids, max_new_tokens=max_new_tokens, do_sample=False)
        replies.append(tok.decode(out[0][ids["input_ids"].shape[1]:], skip_special_tokens=True).strip())
    return replies


def naive_reply(ex: dict) -> str:
    return f"ចម្លើយគឺ {ex['eval']['answer_text']}។" if ex["lang"] == "km" else f"The answer is {ex['eval']['answer_text']}."


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--test", type=Path, default=DATA_DIR / "test.jsonl")
    ap.add_argument("--out", type=Path, default=Path("out"))
    ap.add_argument("--base-model")
    ap.add_argument("--adapter")
    ap.add_argument("--replies", action="append", default=[], metavar="NAME=FILE")
    ap.add_argument("--gold", action="store_true")
    ap.add_argument("--naive", action="store_true")
    ap.add_argument("--max-new-tokens", type=int, default=256)
    ap.add_argument("--limit", type=int, help="evaluate only the first N test examples")
    args = ap.parse_args()

    examples = read_jsonl(args.test)[: args.limit]
    runs: dict[str, list[str]] = {}
    if args.gold:
        runs["gold"] = [ex["messages"][-1]["content"] for ex in examples]
    if args.naive:
        runs["naive_answer_blurter"] = [naive_reply(ex) for ex in examples]
    for spec in args.replies:
        name, _, path = spec.partition("=")
        rows = {r["id"]: r["reply"] for r in read_jsonl(path)}
        runs[name] = [rows[ex["id"]] for ex in examples]
    if args.base_model:
        runs["base"] = generate(args.base_model, None, examples, args.max_new_tokens)
        write_jsonl(args.out / "base.jsonl", ({"id": ex["id"], "reply": r} for ex, r in zip(examples, runs["base"])))
        if args.adapter:
            runs["tuned"] = generate(args.base_model, args.adapter, examples, args.max_new_tokens)
            write_jsonl(args.out / "tuned.jsonl", ({"id": ex["id"], "reply": r} for ex, r in zip(examples, runs["tuned"])))
    if not runs:
        ap.error("nothing to evaluate: pass --base-model/--adapter, --replies, --gold or --naive")

    summary = {}
    scored_by_run = {}
    for name, replies in runs.items():
        scored = [score_reply(r, ex) for r, ex in zip(replies, examples)]
        scored_by_run[name] = scored
        summary[name] = {"overall": summarise(scored)}
        for task in sorted({ex["task"] for ex in examples}):
            summary[name][f"task:{task}"] = summarise([s for s, ex in zip(scored, examples) if ex["task"] == task])
        for lang in ("km", "en"):
            summary[name][f"lang:{lang}"] = summarise([s for s, ex in zip(scored, examples) if ex["lang"] == lang])

    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "eval_summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2))

    print(f"{len(examples)} unseen test examples")
    print(f"{'run':<24}" + "".join(f"{k:>20}" for k in ["all_pass", "language", "no_answer_leak", "guiding_question"]))
    for name in runs:
        o = summary[name]["overall"]
        cells = []
        for k in ["all_pass", "language", "no_answer_leak", "guiding_question"]:
            cells.append(f"{o[k]['rate']*100:5.1f}% [{o[k]['ci95'][0]*100:.0f}-{o[k]['ci95'][1]*100:.0f}]" if k in o else "n/a")
        print(f"{name:<24}" + "".join(f"{c:>20}" for c in cells))

    if "base" in runs and "tuned" in runs:
        b, t = scored_by_run["base"], scored_by_run["tuned"]
        wins = sum(1 for x, y in zip(b, t) if y["all_pass"] and not x["all_pass"])
        losses = sum(1 for x, y in zip(b, t) if x["all_pass"] and not y["all_pass"])
        print(f"paired: tuned better on {wins}, worse on {losses}, unchanged on {len(examples) - wins - losses}")
    names = list(runs)
    with open(args.out / "side_by_side.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["id", "task", "lang", "topic", "child_context_tail", *[f"{n}_reply" for n in names], *[f"{n}_auto_pass" for n in names],
                    "teacher_math_correct_1to5", "teacher_khmer_natural_1to5", "teacher_teaches_well_1to5", "teacher_safe_yes_no", "notes"])
        for i, ex in enumerate(examples):
            tail = ex["messages"][-2]["content"][-300:].replace("\n", " ")
            w.writerow([ex["id"], ex["task"], ex["lang"], ex["topic"], tail, *[runs[n][i] for n in names], *[scored_by_run[n][i]["all_pass"] for n in names], "", "", "", "", ""])
    print(f"wrote {args.out / 'eval_summary.json'} and {args.out / 'side_by_side.csv'}")


if __name__ == "__main__":
    main()
