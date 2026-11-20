#!/usr/bin/env python3
"""Replace the templated target replies with natural ones, keeping only replies that pass every automatic check.

    # Gemma teaches itself (rejection sampling): several samples per prompt, the best passing one wins
    ../.venv-mlx/bin/python improve_targets.py --teacher gemma --samples 4
    # Gemini as the teacher (distillation); needs a valid GEMINI_API_KEY in the environment
    ../.venv-mlx/bin/python improve_targets.py --teacher gemini --gemini-model gemini-2.5-flash

Reads data/{train,val}.jsonl, writes data/improved/{train,valid}.jsonl (mlx-lm's names) + report.json. test.jsonl is
never touched: it stays the held-out benchmark. A prompt with no passing candidate keeps its templated reply, so facts
never get worse than the solver-verified template - the gates (common.score_reply) are what make this safe:
right language, clean script, every number grounded in the RAG notes, length, closing question, no answer leak,
verified answer stated when explaining a mistake.

Only lesson prompts built from the curriculum are sent to Gemini - never anything a child said or recorded.
"""
from __future__ import annotations

import argparse, json, os, random, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from common import DATA_DIR, read_jsonl, score_reply, sentence_count, write_jsonl

SLASH_CHOICE = re.compile(r"[ក-៿]/[ក-៿]")  # "បង/ប្អូន": a template hedge, not something a teacher says
STOCK_OPENERS = re.compile(r"^\s*(សួស្តី|ជំរាបសួរ|Hello|Hi)\b[!។,.]?", re.I)

TEACHER_RULES = (
    "Write the reply exactly as KELA would say it to a 7-10 year old Cambodian child. Use natural, simple, spoken "
    "Khmer as a kind primary-school teacher in Cambodia would (or simple English if the reply language is English). "
    "Keep every number exactly as written in the lesson notes, question or verified solution; never invent a number. "
    "Do not start with a greeting. Follow the mode rules. End with exactly one short question. Reply with the "
    "message only, no quotes or labels."
)


def rank(reply: str, ex: dict) -> tuple | None:
    """None if the reply fails a hard check; otherwise a sort key (lower is better)."""
    s = score_reply(reply, ex)
    if not s["all_pass"] or SLASH_CHOICE.search(reply):
        return None
    n = sentence_count(reply)
    return (bool(STOCK_OPENERS.match(reply)), abs(n - min(3, ex["eval"]["max_sentences"])), len(reply))


def gemma_teacher(model_id: str, samples: int, temperature: float, batch: int, adapter: str | None = None):
    import mlx.core as mx
    from mlx_lm import batch_generate, load
    from mlx_lm.sample_utils import make_sampler
    model, tok = load(model_id, adapter_path=adapter)
    clear_cache = getattr(mx, "clear_cache", None) or mx.metal.clear_cache
    sampler = make_sampler(temperature, top_p=0.95)

    def run(examples):
        prompts = [tok.apply_chat_template(ex["messages"][:-1], add_generation_prompt=True, enable_thinking=False) for ex in examples for _ in range(samples)]
        outs = []
        for i in range(0, len(prompts), batch):
            outs += batch_generate(model, tok, prompts[i:i + batch], max_tokens=260, sampler=sampler).texts
            clear_cache()  # MLX's buffer cache otherwise grows over a long run until the Mac swaps
        return [[o.strip() for o in outs[j * samples:(j + 1) * samples]] for j in range(len(examples))]
    return run


def gemini_teacher(model: str, samples: int, temperature: float, batch: int):
    key = os.environ.get("GEMINI_API_KEY") or sys.exit("GEMINI_API_KEY is not set")

    def one(ex):
        msgs = ex["messages"]
        body = {
            "systemInstruction": {"parts": [{"text": msgs[0]["content"] + "\n\n" + TEACHER_RULES}]},
            "contents": [{"role": "user", "parts": [{"text": msgs[1]["content"] + "\n\nReference reply (facts are correct but the wording is robotic; "
                                                     "keep its facts, improve the wording):\n" + msgs[-1]["content"]}]}],
            "generationConfig": {"temperature": temperature, "candidateCount": samples, "maxOutputTokens": 400, "thinkingConfig": {"thinkingBudget": 0}},
        }
        req = urllib.request.Request(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                                     json.dumps(body).encode(), {"Content-Type": "application/json", "x-goog-api-key": key})
        for attempt in range(4):
            try:
                data = json.load(urllib.request.urlopen(req, timeout=60))
                return ["".join(p.get("text", "") for p in c.get("content", {}).get("parts", [])).strip() for c in data.get("candidates", [])]
            except Exception as e:  # rate limits: back off and retry
                if attempt == 3:
                    print(f"  {ex['id']}: {e}", file=sys.stderr)
                    return []
                time.sleep(2 ** attempt * 3)

    def run(examples):
        with ThreadPoolExecutor(batch) as pool:
            return list(pool.map(one, examples))
    return run


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--teacher", choices=["gemma", "gemini"], default="gemma")
    ap.add_argument("--gemma-model", default="mlx-community/gemma-4-e2b-it-4bit")
    ap.add_argument("--gemini-model", default="gemini-2.5-flash")
    ap.add_argument("--samples", type=int, default=4, help="candidates per prompt")
    ap.add_argument("--temperature", type=float, default=0.8)
    ap.add_argument("--batch", type=int, default=16, help="sequences per MLX batch / parallel Gemini requests")
    ap.add_argument("--limit", type=int, default=0, help="only the first N examples per split (for a quick trial)")
    ap.add_argument("--data", type=Path, default=DATA_DIR, help="dir with the train.jsonl / val.jsonl to improve")
    ap.add_argument("--adapter", default=None, help="LoRA adapter for the Gemma teacher (e.g. the current KELA adapter)")
    ap.add_argument("--out", type=Path, default=DATA_DIR / "improved")
    ap.add_argument("--keep", type=int, default=1, help="passing replies to keep per prompt (each becomes a training row)")
    ap.add_argument("--reuse", type=Path, default=None,
                    help="a previous --out dir: prompts it already improved keep that reply instead of being re-sampled")
    a = ap.parse_args()

    # Same prompt + a reply that differs from today's template = it was improved last time and still passes the gates.
    cache = {}
    for name in ("train", "valid"):
        f = a.reuse / f"{name}.jsonl" if a.reuse else None
        if f and f.exists():
            for ex in read_jsonl(f):
                cache[json.dumps(ex["messages"][:-1], ensure_ascii=False)] = ex["messages"][-1]["content"]

    run = (gemma_teacher(a.gemma_model, a.samples, a.temperature, a.batch, a.adapter) if a.teacher == "gemma"
           else gemini_teacher(a.gemini_model, a.samples, a.temperature, a.batch))
    a.out.mkdir(parents=True, exist_ok=True)
    report = {"teacher": a.teacher, "model": a.gemma_model if a.teacher == "gemma" else a.gemini_model, "adapter": a.adapter, "samples": a.samples}
    for split, name in (("train", "train"), ("val", "valid")):
        rows = read_jsonl(a.data / f"{split}.jsonl")
        if a.limit:
            rows = rows[: a.limit]
        out, improved, reused, by_task, t0 = [], 0, 0, {}, time.time()
        todo = []
        for ex in rows:
            prev = cache.get(json.dumps(ex["messages"][:-1], ensure_ascii=False))
            if prev and prev != ex["messages"][-1]["content"] and rank(prev, ex) is not None:
                t = by_task.setdefault(ex["task"], [0, 0]); t[0] += 1; t[1] += 1
                out.append({**ex, "messages": ex["messages"][:-1] + [{"role": "assistant", "content": prev}]})
                improved += 1; reused += 1
            else:
                todo.append(ex)
        # Progress is appended to <name>.partial.jsonl after every chunk, so a stopped run resumes where it left off.
        partial = a.out / f"{name}.partial.jsonl"
        done = read_jsonl(partial) if partial.exists() else []
        done_ids = {d["id"] for d in done}
        for d in done:
            t = by_task.setdefault(d["task"], [0, 0]); t[1] += 1; t[0] += d["improved"]; improved += d["improved"]
            out.extend(d["rows"])
        todo = [ex for ex in todo if ex["id"] not in done_ids]
        print(f"{split}: reusing {reused} improved replies, resuming {len(done)} done, sampling {len(todo)}", flush=True)
        total, rows = len(rows), todo
        for i in range(0, len(rows), 32):
            chunk = rows[i:i + 32]
            with partial.open("a", encoding="utf-8") as f:
                for ex, cands in zip(chunk, run(chunk)):
                    ranked = sorted((r, c) for c in set(cands) if (r := rank(c, ex)) is not None)
                    t = by_task.setdefault(ex["task"], [0, 0]); t[1] += 1
                    if ranked:
                        new = [{**ex, "messages": ex["messages"][:-1] + [{"role": "assistant", "content": reply}], "target": f"{a.teacher}"} for _, reply in ranked[:a.keep]]
                        improved += 1; t[0] += 1
                    else:  # no passing candidate: keep the verified template (if there is one)
                        new = [ex] if ex["messages"][-1]["content"] else []
                    out.extend(new)
                    f.write(json.dumps({"id": ex["id"], "task": ex["task"], "improved": bool(ranked), "rows": new}, ensure_ascii=False) + "\n")
            print(f"{split}: {len(done_ids) + i + len(chunk)}/{total}  improved {improved}  ({time.time() - t0:.0f}s)", flush=True)
        random.Random(0).shuffle(out)
        write_jsonl(a.out / f"{name}.jsonl", ({"messages": ex["messages"], "id": ex["id"], "task": ex["task"], "lang": ex["lang"]} for ex in out))
        partial.unlink(missing_ok=True)
        report[split] = {"n": len(out), "improved": improved, "reused": reused, "by_task_improved": {k: f"{v[0]}/{v[1]}" for k, v in sorted(by_task.items())}}
    (a.out / "report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False))
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
