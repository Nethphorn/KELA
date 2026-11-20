#!/usr/bin/env python3
"""Score Gemma 4 E2B (MLX), with or without the KELA adapter, on the held-out test set.

    ../.venv-mlx/bin/python eval_mlx.py --n 120                                   # base model
    ../.venv-mlx/bin/python eval_mlx.py --n 120 --adapter ../models/kela-gemma4-lora

Same prompts the server sends (thinking off, greedy decoding) and the same checks as training data
(common.score_reply). Writes out/eval_<name>.json with every reply so a Khmer-speaking teacher can read them -
these checks cannot tell whether the Khmer is natural or the teaching is good.
"""
import argparse, json, random, time
from pathlib import Path

from common import DATA_DIR, read_jsonl, score_reply, summarise


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="mlx-community/gemma-4-e2b-it-4bit")
    ap.add_argument("--adapter", default=None)
    ap.add_argument("--n", type=int, default=120, help="test examples, stratified by task (0 = all)")
    ap.add_argument("--lang", choices=["km", "en", "all"], default="all")
    ap.add_argument("--test", type=Path, nargs="+", default=[DATA_DIR / "test.jsonl"], help="held-out test file(s)")
    ap.add_argument("--name", default=None, help="suffix for the output file name")
    ap.add_argument("--out", type=Path, default=Path("out"))
    a = ap.parse_args()

    from mlx_lm import batch_generate, load
    model, tok = load(a.model, adapter_path=a.adapter)
    rows = [e for f in a.test for e in read_jsonl(f) if a.lang == "all" or e["lang"] == a.lang]
    if a.n:
        rnd, by_task = random.Random(7), {}
        for e in rows:
            by_task.setdefault(e["task"], []).append(e)
        per = max(1, a.n // len(by_task))
        rows = [x for _, xs in sorted(by_task.items()) for x in rnd.sample(xs, min(per, len(xs)))]

    t0 = time.time()
    prompts = [tok.apply_chat_template(e["messages"][:-1], add_generation_prompt=True, enable_thinking=False) for e in rows]
    replies = []
    for i in range(0, len(prompts), 16):
        replies += [r.strip() for r in batch_generate(model, tok, prompts[i:i + 16], max_tokens=260).texts]
    scored = [score_reply(r, e) for r, e in zip(replies, rows)]
    summary = summarise(scored)
    name = (Path(a.adapter).name if a.adapter else "base") + (f"_{a.name}" if a.name else "")
    print(f"{name}: {len(rows)} examples, {(time.time() - t0) / len(rows):.2f}s each (batched)")
    for k, v in summary.items():
        print(f"  {k:<24}{v['pass']:>4}/{v['n']:<4} {v['rate']:.0%}  95% CI {v['ci95']}")
    by_task = {}
    for e, s in zip(rows, scored):
        t = by_task.setdefault(f"{e['task']}/{e['lang']}", [0, 0]); t[0] += s["all_pass"]; t[1] += 1
    print("  all_pass by task:", {k: f"{p}/{n}" for k, (p, n) in sorted(by_task.items())})
    a.out.mkdir(exist_ok=True)
    (a.out / f"eval_{name}.json").write_text(json.dumps({"summary": summary, "replies": [
        {"id": e["id"], "task": e["task"], "lang": e["lang"], "reply": r, "reference": e["messages"][-1]["content"], **s}
        for e, r, s in zip(rows, replies, scored)]}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
