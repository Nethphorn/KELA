"""One text-normalisation and scoring policy for every ASR number KELA reports.

Every script that computes CER/WER (asr_eval.py, finetune_asr_v2.py, calibrate_confidence.py) imports from here, so a
change of policy reaches all of them at once and old and new results stay comparable.

Policy (v1)
  1. Unicode NFC, zero-width characters removed (ZWSP U+200B is used in Khmer as an invisible word break; it is not
     something a child says), NBSP -> space. Same as the tokenizer's own normalize_text.
  2. Punctuation removed ( ? ! ។ ៕ , . : ; quotes brackets dashes ).
  3. CER: computed on the remaining characters with ALL spaces removed. Khmer is written without spaces between
     words, so spacing differences are not recognition errors. This is the same as finetune_asr.norm, so CER numbers
     are comparable with var/asr-ft.log and data/asr/before.json.
  4. CER_num ("number-insensitive"): as CER, but digits are first spelled out as Khmer words on BOTH sides
     (khmer_text.for_speech). The model writes numbers inconsistently ("ប្រាំបី" -> "5 3"); this variant shows how much
     of the error is only number formatting.
  5. WER: both sides are segmented into words with khmercut (a CRF word segmenter) after steps 1-2, then compared.
     Segmenter mistakes affect both sides alike, but treat WER as a secondary number; CER is the headline metric.
  6. Latin letters are lower-cased (code-switching: "Grade" == "grade").
"""
from __future__ import annotations

import re
import unicodedata
from functools import lru_cache

import jiwer

POLICY_VERSION = "kela-asr-text-v1"

_ZERO_WIDTH = ("​", "‌", "‍", "⁠", "﻿")
PUNCT = re.compile(r"[?？!！។៕៖,，.:;\"'“”‘’«»‹›()\[\]{}…–—\-_/|]+")
KH_DIGITS = str.maketrans("០១២៣៤៥៦៧៨៩", "0123456789")
LATIN_WORD = re.compile(r"[A-Za-z]+")
KHMER_CHAR = re.compile(r"[ក-៿]")


def clean(text: str) -> str:
    """Steps 1, 2 and 6: NFC, no zero-width chars, no punctuation, single spaces, Latin lower-cased."""
    text = unicodedata.normalize("NFC", text or "")
    for ch in _ZERO_WIDTH:
        text = text.replace(ch, "")
    text = text.replace("\xa0", " ")
    text = PUNCT.sub(" ", text)
    text = LATIN_WORD.sub(lambda m: m.group(0).lower(), text)
    return " ".join(text.split())


def for_cer(text: str) -> str:
    return clean(text).replace(" ", "")


def numbers_as_words(text: str) -> str:
    import khmer_text  # local import: khmer_text pulls nothing heavy, but keep this module importable on its own
    return khmer_text.for_speech(clean(text).translate(KH_DIGITS))


def for_cer_num(text: str) -> str:
    return for_cer(numbers_as_words(text))


@lru_cache(maxsize=20000)
def words(text: str) -> tuple[str, ...]:
    """Khmer word segmentation (khmercut) of cleaned text; Latin words and digits stay whole."""
    from khmercut import tokenize
    out: list[str] = []
    for chunk in clean(text).split():
        if KHMER_CHAR.search(chunk):
            out += [w for w in tokenize(chunk) if w.strip()]
        else:
            out.append(chunk)
    return tuple(out)


def _safe(xs):
    return [x if x else "∅" for x in xs]  # jiwer refuses empty strings; an empty hypothesis is 100% wrong


def cer(refs: list[str], hyps: list[str]) -> float:
    return jiwer.cer(_safe([for_cer(r) for r in refs]), _safe([for_cer(h) for h in hyps]))


def cer_num(refs: list[str], hyps: list[str]) -> float:
    return jiwer.cer(_safe([for_cer_num(r) for r in refs]), _safe([for_cer_num(h) for h in hyps]))


def wer(refs: list[str], hyps: list[str]) -> float:
    return jiwer.wer(_safe([" ".join(words(r)) for r in refs]), _safe([" ".join(words(h)) for h in hyps]))


def char_edits(ref: str, hyp: str) -> tuple[int, int]:
    """(edit distance, reference length) on the CER string, for pooling and per-utterance CER."""
    r, h = for_cer(ref), for_cer(hyp)
    if not r:
        return len(h), 0
    out = jiwer.process_characters(r, h or "∅")
    return out.substitutions + out.deletions + out.insertions, len(r)


def has_latin(text: str) -> bool:
    return bool(LATIN_WORD.search(text or ""))
