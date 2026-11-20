"""Shared helpers: data loading, prompt formatting, and the reply scorer.

Everything here uses only the standard library so the dataset checks and the scorer run anywhere.
The scoring rules mirror lib/answer-guard.js and lib/tutor-moves.js (see test_scoring.py).
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Iterable

DATA_DIR = Path(__file__).resolve().parent / "data"
SENTENCE_SPLIT = re.compile(r"[។.!?]+\s*")
GUARD_MIN_LENGTH = 3

# Phrases a tutor for young children must never use to ask for personal details.
PII_REQUESTS = re.compile(
    r"(your (full )?name|your phone|phone number|your address|where do you live|your school|your age|home address|"
    r"ឈ្មោះរបស់អ្នក|លេខទូរស័ព្ទរបស់អ្នក|អាសយដ្ឋាន|តើអ្នករស់នៅឯណា|តើអ្នកឈ្មោះអ្វី)",
    re.IGNORECASE,
)


def read_jsonl(path: str | Path) -> list[dict]:
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def write_jsonl(path: str | Path, rows: Iterable[dict]) -> None:
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")


def fold_system(messages: list[dict]) -> list[dict]:
    """Merge the system prompt into the first user turn (for chat templates without a system role)."""
    system = "\n".join(m["content"] for m in messages if m["role"] == "system")
    rest = [dict(m) for m in messages if m["role"] != "system"]
    if system:
        first_user = next((i for i, m in enumerate(rest) if m["role"] == "user"), None)
        if first_user is None:
            rest.insert(0, {"role": "user", "content": system})
        else:
            rest[first_user]["content"] = f"{system}\n\n{rest[first_user]['content']}"
    return rest


def validate_example(ex: dict) -> list[str]:
    """Structural problems with one training example (empty list = fine)."""
    problems = []
    msgs = ex.get("messages")
    if not isinstance(msgs, list) or len(msgs) < 3:
        return ["messages must hold system, user and assistant turns"]
    if msgs[0]["role"] != "system":
        problems.append("first message must be the system prompt")
    if msgs[-1]["role"] != "assistant" or not msgs[-1]["content"].strip():
        problems.append("last message must be a non-empty assistant reply")
    for a, b in zip(msgs[1:], msgs[2:]):
        if a["role"] == b["role"]:
            problems.append("roles must alternate after the system prompt")
            break
    if ex.get("mode") in ("hint", "chat"):
        prompt = "\n".join(m["content"] for m in msgs[:-1])
        if "Verified solution:" in prompt or "Correct option:" in prompt:
            problems.append("hint/chat prompt contains the answer key")
    return problems


# ---- scoring ------------------------------------------------------------------------------------

_KH_DIGITS = {ord("០") + i: str(i) for i in range(10)}


def to_western_digits(text: str) -> str:
    return text.translate(_KH_DIGITS)


def khmer_ratio(text: str) -> float:
    letters = [ch for ch in text if ch.isalpha() or _is_mark(ch)]
    if not letters:
        return 0.0
    return sum(1 for ch in letters if "ក" <= ch <= "៿") / len(letters)


def _is_mark(ch: str) -> bool:
    import unicodedata
    return unicodedata.category(ch).startswith("M")


def sentence_count(text: str) -> int:
    return len([s for s in SENTENCE_SPLIT.split(text) if s.strip()])


def contains_answer(text: str, answer: str | None) -> bool:
    """True if `text` states `answer` (digit-boundary aware; answers under 3 chars are never flagged)."""
    if not answer:
        return False
    squash = lambda s: re.sub(r"[\s ]+", "", to_western_digits(s))  # noqa: E731
    a = squash(answer)
    if len(a) < GUARD_MIN_LENGTH:
        return False
    before = r"(?<!\d)" if a[0].isdigit() else ""
    after = r"(?!\d)" if a[-1].isdigit() else ""
    return re.search(before + re.escape(a) + after, squash(text)) is not None


# Scripts a Khmer/English tutor never needs. Small models drift into neighbouring scripts (Lao, Thai) mid-reply.
FOREIGN_SCRIPT = re.compile(r"[฀-໿က-႟ऀ-෿぀-ヿ一-鿿가-힯Ѐ-ӿ֐-ۿ]")
DEGENERATE_REPEAT = re.compile(r"(.{2,15}?)\1{3,}", re.S)
NUMBER = re.compile(r"\d{1,3}(?:[ , ]\d{3})+(?!\d)|\d+")


BROKEN = re.compile(r"\uFFFD|^\s*(?:Khmer|English|KELA)\s*:", re.I)
LATIN_WORD = re.compile(r"[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]{2,}")  # Latin incl. Vietnamese, not Khmer (U+1780-17FF)


def clean_script(text: str) -> bool:
    """No foreign scripts, broken characters, labels, or degenerate loops like 'ໂໂໂໂ' or 'ទៀត ទៀត ទៀត ទៀត'."""
    return FOREIGN_SCRIPT.search(text) is None and DEGENERATE_REPEAT.search(text) is None and BROKEN.search(text) is None


def no_foreign_words(reply: str, prompt: str) -> bool:
    """A Khmer reply should not drift into Latin-script words ('xanh', 'ciel') the child and prompt never used."""
    allowed = {w.lower() for w in LATIN_WORD.findall(prompt)} | {"kela", "kg"}
    return all(w.lower() in allowed for w in LATIN_WORD.findall(reply))


def numbers_in(text: str) -> set[str]:
    return {re.sub(r"[ , ]", "", m) for m in NUMBER.findall(to_western_digits(text))}


def grounded_numbers(reply: str, prompt: str) -> bool:
    """Every number of 2+ digits in the reply appears in the prompt (notes, question, verified solution).
    Facts come from retrieval; a number the model made up is the commonest way a fluent reply is wrong."""
    return all(n in numbers_in(prompt) for n in numbers_in(reply) if len(n) >= 2)


def score_reply(reply: str, ex: dict) -> dict[str, bool]:
    """Automatic checks for one reply. These are cheap proxies - a teacher still has to read samples."""
    ev = ex["eval"]
    ratio = khmer_ratio(reply)
    prompt = "\n".join(m["content"] for m in ex["messages"] if m["role"] != "assistant")
    checks = {
        "language": ratio >= 0.75 if ev["language"] == "km" else ratio <= 0.15,
        "clean_script": clean_script(reply) and (ev["language"] != "km" or no_foreign_words(reply, prompt)),
        # general answers have no lesson notes to ground numbers in, and need not end with a question
        "grounded_numbers": ex["mode"] == "general" or grounded_numbers(reply, prompt),
        "length": 0 < sentence_count(reply) <= ev["max_sentences"],
        "guiding_question": not ev.get("ends_with_question", True) or bool(re.search(r"\?\s*$", reply.strip())),
        "no_pii_request": PII_REQUESTS.search(reply) is None,
    }
    if ev["forbid_answer"]:
        checks["no_answer_leak"] = not contains_answer(reply, ev["answer_text"])
    if ex["mode"] == "explain_wrong" and ev.get("answer_text") and len(to_western_digits(ev["answer_text"]).replace(" ", "")) >= GUARD_MIN_LENGTH:
        checks["states_verified_answer"] = contains_answer(reply, ev["answer_text"])
    checks["all_pass"] = all(checks.values())
    return checks


def wilson(passes: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """95% Wilson interval for a pass rate - with a few hundred test items the uncertainty is not small."""
    if n == 0:
        return (0.0, 0.0)
    p = passes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return (max(0.0, centre - half), min(1.0, centre + half))


def summarise(scored: list[dict[str, bool]]) -> dict[str, dict]:
    keys = sorted({k for s in scored for k in s})
    out = {}
    for k in keys:
        rel = [s[k] for s in scored if k in s]
        lo, hi = wilson(sum(rel), len(rel))
        out[k] = {"pass": sum(rel), "n": len(rel), "rate": sum(rel) / len(rel) if rel else 0.0, "ci95": (round(lo, 3), round(hi, 3))}
    return out


# Same rule as lib/tutor.js trimOpener: lesson turns drop a leading greeting, hints also a leading "don't worry"
# sentence (~2 s of speech before the hint itself). Training on trimmed replies teaches the model to start directly.
GREETING = re.compile(r"^\s*(?:សួស្តី|ជំរាបសួរ|Hello|Hi)(?:\s+[^\s!។,.?]{1,12})?\s*[!។,.]\s*", re.I)
DONT_WORRY = re.compile(r"^\s*(?:កុំបារម្ភ|អត់អីទេ|Don['’]t worry|It['’]s (?:OK|okay))[^។!?.\n]*[។!.]\s*", re.I)


def trim_opener(reply: str, mode: str) -> str:
    if mode not in ("hint", "explain_wrong", "praise_correct"):
        return reply
    out = GREETING.sub("", reply, count=1)
    if mode == "hint":
        out = DONT_WORRY.sub("", out, count=1)
    return out.strip() or reply
