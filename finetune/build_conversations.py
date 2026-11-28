#!/usr/bin/env python3
"""Turn single-turn tutor examples into multi-turn voice-mode conversations, so the model learns to answer the
current turn when earlier turns are in its context (voice mode sends the last 3 exchanges with every request).

    ../.venv-mlx/bin/python build_conversations.py                      # -> data/improved_v3 + data/test_conv.jsonl
    ../.venv-mlx/bin/python build_conversations.py --per-example 3 --max-tokens 1000

Shape matches lib/tutor-prompt.js: system, then history as plain {child text, KELA reply} pairs, then the full
current-turn prompt (mode rules + lesson notes + "Child says: ..."). Only the last reply is trained on
(--mask-prompt), and it is the existing, already-verified target - no new replies are invented here.

History replies have their greeting trimmed (as lib/tutor.js does); the final target is trimmed too unless the child
greeted, since a greeting on every spoken turn sounds robotic. About 60% of conversations stay on the same lesson
topic, the rest switch topic, as children do. The oldest exchange is dropped until the prompt fits --max-tokens.
"""
import argparse, random, re
from pathlib import Path

from common import DATA_DIR, GREETING, read_jsonl, write_jsonl

VOICE_TASKS = {"ask_answer", "concept", "general", "personal_info", "tired", "frustrated"}
CHILD_SAYS = re.compile(r"Child says:\s*(.+)\s*$", re.S)
NOTE_TITLE = re.compile(r"Lesson note 1:\s*(.+)")
CHILD_GREETED = re.compile(r"សួស្តី|ជំរាបសួរ|\b(?:hello|hi|hey|good (?:morning|afternoon|evening))\b", re.I)


def child_text(ex):
    m = CHILD_SAYS.search(ex["messages"][1]["content"])
    return m.group(1).strip() if m else None


def topic(ex):
    m = NOTE_TITLE.search(ex["messages"][1]["content"])
    return m.group(1).strip() if m else "general"


def trim(reply):
    out = GREETING.sub("", reply, count=1).strip()
    return out or reply


def build(finals, pool, per_example, rnd, fits):
    pool = [p for p in pool if child_text(p)]
    by_lang_topic, by_lang = {}, {}
    for p in pool:
        by_lang.setdefault(p["lang"], []).append(p)
        by_lang_topic.setdefault((p["lang"], topic(p)), []).append(p)
    out, dropped = [], 0
    for ex in finals:
        said = child_text(ex)
        if not said:
            continue
        for k in range(per_example):
            n_prev = rnd.choice([1, 2, 2, 3, 3])
            same = by_lang_topic.get((ex["lang"], topic(ex)), [])
            prev = []
            for _ in range(n_prev):
                src = same if same and rnd.random() < 0.6 else by_lang[ex["lang"]]
                p = rnd.choice(src)
                if p is not ex and child_text(p) != said:
                    prev.append(p)
            history = []
            for p in prev:
                history += [{"role": "user", "content": child_text(p)},
                            {"role": "assistant", "content": trim(p["messages"][2]["content"])}]
            target = ex["messages"][2]["content"]
            if not CHILD_GREETED.search(said):
                target = trim(target)
            msgs = [ex["messages"][0], *history, ex["messages"][1], {"role": "assistant", "content": target}]
            while history and not fits(msgs):
                history = history[2:]
                msgs = [ex["messages"][0], *history, ex["messages"][1], msgs[-1]]
            if not history or not fits(msgs):
                dropped += 1
                continue
            row = {**ex, "id": f"conv{k}-{ex['id']}", "messages": msgs, "turns": len(history) // 2 + 1}
            out.append(row)
    return out, dropped


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", type=Path, default=DATA_DIR / "improved_v2")
    ap.add_argument("--out", type=Path, default=DATA_DIR / "improved_v3")
    ap.add_argument("--test-out", type=Path, default=DATA_DIR / "test_conv.jsonl")
    ap.add_argument("--per-example", type=int, default=2, help="conversations built around each voice-style example")
    ap.add_argument("--max-tokens", type=int, default=1000, help="training uses --max-seq-length 1024")
    ap.add_argument("--model", default="mlx-community/gemma-4-e2b-it-4bit")
    ap.add_argument("--seed", type=int, default=20261124)
    a = ap.parse_args()
    rnd = random.Random(a.seed)

    from transformers import AutoTokenizer
    tok = AutoTokenizer.from_pretrained(a.model)

    def fits(msgs):
        ids = tok.apply_chat_template(msgs, tokenize=True, enable_thinking=False)
        ids = ids["input_ids"] if isinstance(ids, dict) else ids
        return len(ids) <= a.max_tokens

    a.out.mkdir(parents=True, exist_ok=True)
    for name in ("train", "valid"):
        rows = read_jsonl(a.src / f"{name}.jsonl")
        voice = [r for r in rows if r.get("task") in VOICE_TASKS]
        conv, dropped = build(voice, voice, a.per_example if name == "train" else 1, rnd, fits)
        mixed = rows + conv
        rnd.shuffle(mixed)
        write_jsonl(a.out / f"{name}.jsonl", mixed)
        print(f"{name}: {len(rows)} single-turn + {len(conv)} multi-turn ({dropped} too long) -> {a.out / (name + '.jsonl')}")

    tests = [r for f in (DATA_DIR / "test.jsonl", DATA_DIR / "general" / "test.jsonl") for r in read_jsonl(f)]
    voice = [r for r in tests if r.get("task") in VOICE_TASKS]
    conv, dropped = build(voice, voice, 1, rnd, fits)
    write_jsonl(a.test_out, conv)
    print(f"test: {len(conv)} multi-turn held-out examples ({dropped} too long) -> {a.test_out}")


if __name__ == "__main__":
    main()
