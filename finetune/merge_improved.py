#!/usr/bin/env python3
"""Merge several improved training sets into one mlx-lm data dir (train.jsonl + valid.jsonl), shuffled.

    ../.venv-mlx/bin/python merge_improved.py data/improved data/improved_lessons23 --out data/improved_v2

Used when a lesson is added: the existing lessons keep the replies already improved for them, and only the new
lesson's prompts go through improve_targets.py. Exact duplicate examples are kept once.

    --drop-tasks off_topic,tired      leave out older examples of tasks whose behaviour changed (off-topic is now
                                      answered, not redirected); general-mode rows (id general-*) are always kept
    --system-from data/general/train.jsonl   use that file's system prompt everywhere, so older examples match today's prompt
    data/general:3                    a dir may carry a weight: its examples are repeated that many times (small sets)

Leading greetings (and "don't worry" before a hint) are trimmed, as the server does (common.trim_opener).
Khmer replies that fail today's script checks (foreign words, broken characters) are dropped, since older sets were
improved before those checks existed.
"""
import argparse, json, random
from pathlib import Path

from common import clean_script, no_foreign_words, read_jsonl, trim_opener, write_jsonl


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("dirs", nargs="+", help="data dirs, optionally dir:weight")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--drop-tasks", default="")
    ap.add_argument("--system-from", type=Path, default=None)
    a = ap.parse_args()
    drop = set(filter(None, a.drop_tasks.split(",")))
    system = read_jsonl(a.system_from)[0]["messages"][0]["content"] if a.system_from else None
    a.out.mkdir(parents=True, exist_ok=True)
    for name in ("train", "valid"):
        seen, rows, dropped = set(), [], 0
        for spec in a.dirs:
            d, _, w = spec.partition(":")
            weight = int(w or 1) if name == "train" else 1
            for ex in read_jsonl(Path(d) / f"{name}.jsonl"):
                if ex.get("task") in drop and not str(ex.get("id", "")).startswith("general-"):
                    continue
                if system and ex["messages"][0]["role"] == "system":
                    ex["messages"][0] = {"role": "system", "content": system}
                reply = trim_opener(ex["messages"][-1]["content"], ex.get("task"))  # task names = mode names here
                ex["messages"][-1] = {"role": "assistant", "content": reply}
                prompt = "\n".join(m["content"] for m in ex["messages"][:-1])
                if not clean_script(reply) or (ex.get("lang") == "km" and not no_foreign_words(reply, prompt)):
                    dropped += 1
                    continue
                key = json.dumps(ex["messages"], ensure_ascii=False)  # whole example: --keep 2 rows share a prompt
                if key not in seen:
                    seen.add(key); rows.extend([ex] * weight)
        random.Random(0).shuffle(rows)
        write_jsonl(a.out / f"{name}.jsonl", rows)
        print(f"{name}: {len(rows)} examples ({dropped} dropped by script checks)")


if __name__ == "__main__":
    main()
