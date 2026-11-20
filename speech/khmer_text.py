"""Khmer number words and the spoken forms of an answer option.

Used twice: TTS reads digits badly, so numbers are spelled out before synthesis; and the answer matcher scores every
way a child might say an option ("8", "ប្រាំបី", "38 000" as "សាមសិបប្រាំបីពាន់" or "បីម៉ឺនប្រាំបីពាន់", "ខ"...).
"""
import re

ONES = ["", "មួយ", "ពីរ", "បី", "បួន", "ប្រាំ", "ប្រាំមួយ", "ប្រាំពីរ", "ប្រាំបី", "ប្រាំបួន"]
TENS = ["", "ដប់", "ម្ភៃ", "សាមសិប", "សែសិប", "ហាសិប", "ហុកសិប", "ចិតសិប", "ប៉ែតសិប", "កៅសិប"]
KH_DIGITS = str.maketrans("០១២៣៤៥៦៧៨៩", "0123456789")
NUMBER = re.compile(r"\d{1,3}(?:[   ]\d{3})+(?!\d)|\d+")
FRACTION = re.compile(r"(\d+|\?)\s*/\s*(\d+)")
LETTERS = [("A", "ក"), ("B", "ខ"), ("C", "គ"), ("D", "ឃ")]
SYMBOLS = {">": ["ធំជាង", "greater than"], "<": ["តូចជាង", "less than"], "=": ["ស្មើ", "equal"],
           "+": ["បូក"], "-": ["ដក"], "−": ["ដក"], "×": ["គុណ"], "÷": ["ចែក"]}


# Each number is built from atoms: (Khmer word, what this ASR model tends to write for it). The model often writes
# number words one digit per word and place words as zeros ("ប្រាំមួយ" -> "5 1", "បីរយ" -> "300", "ប្រាំបីពាន់" ->
# "5 3ពាន់"), so the matcher scores mixes of the two.
def _ones(d):
    return [] if d == 0 else [("ប្រាំ", "5"), (ONES[d - 5], str(d - 5))] if d > 5 else [(ONES[d], str(d))]


def _below_1000_atoms(n):
    out = (_ones(n // 100) + [("រយ", "00")]) if n >= 100 else []
    return out + ([(TENS[n % 100 // 10], str(n % 100 // 10 * 10))] if n % 100 >= 10 else []) + _ones(n % 10)


def atoms_thousands(n):
    """38000 -> សាមសិប ប្រាំ បី ពាន់ (counting in thousands, common in everyday speech)."""
    if n == 0:
        return [("សូន្យ", "0")]
    out = []
    if n >= 1_000_000:
        out += atoms_thousands(n // 1_000_000) + [("លាន", "000000")]; n %= 1_000_000
    if n >= 1000:
        out += _below_1000_atoms(n // 1000) + [("ពាន់", "000")]; n %= 1000
    return out + _below_1000_atoms(n)


def atoms_myriads(n):
    """38000 -> បី ម៉ឺន ប្រាំ បី ពាន់ (Khmer place names, as the curriculum teaches them)."""
    if n == 0:
        return [("សូន្យ", "0")]
    out = []
    if n >= 1_000_000:
        out += atoms_myriads(n // 1_000_000) + [("លាន", "000000")]; n %= 1_000_000
    for value, name in ((100_000, "សែន"), (10_000, "ម៉ឺន"), (1000, "ពាន់")):
        if n >= value:
            out += _ones(n // value) + [(name, "0" * len(str(value // 10)))]; n %= value
    return out + _below_1000_atoms(n)


def words_myriads(n):
    return "".join(k for k, _ in atoms_myriads(n))


def mixes(atoms, limit=6):
    """Ways of writing the atoms as words or digits, joined tight or spaced. Short numbers try every per-atom mix;
    long ones switch number words and place words between word and digit form as two groups (8 forms, not 2**n)."""
    from itertools import product
    if len(atoms) <= limit:
        choices = product(*[sorted({k, d}) for k, d in atoms])
    else:
        is_place = [d.strip("0") == "" and len(d) > 1 and not k.endswith("សិប") for k, d in atoms]
        choices = [[d if (place if p else num) else k for (k, d), p in zip(atoms, is_place)] for num, place in product((0, 1), repeat=2)]
    return [sep.join(c) for c in choices for sep in ("", " ")]


def as_number(text):
    s = text.translate(KH_DIGITS).strip()
    return int(re.sub(r"[   ]", "", s)) if NUMBER.fullmatch(s) else None


def spoken_forms(option, index):
    """Every surface form worth scoring for one option, deduplicated."""
    text = option.translate(KH_DIGITS).strip()
    forms = [text]
    n = as_number(text)
    if n is not None:
        forms += [str(n), f"{n:,}", *mixes(atoms_thousands(n)), *mixes(atoms_myriads(n))]
    fractions = FRACTION.findall(text)
    if fractions and FRACTION.sub("", text).strip(" ;") == "":  # "2/4", or a list "2/8 ; 3/8 ; 4/8"
        forms += [" ".join(f) for f in zip(*(_fraction_forms(int(a), int(b)) for a, b in fractions))]
    forms += SYMBOLS.get(text, [])
    if index < len(LETTERS):
        forms += list(LETTERS[index])
    return list(dict.fromkeys(f for f in forms if f))


def _fraction_forms(a, b):
    """A fraction is read "a ភាគ b" (3/4 = បីភាគបួន); the ASR may write either part as digits."""
    wa, wb = words_myriads(a) or "សូន្យ", words_myriads(b)
    return [f"{wa}ភាគ{wb}", f"{a}ភាគ{b}", f"{a} ភាគ {b}", f"{wa} ភាគ {wb}", f"{a}/{b}"]


MONTHS = ["មករា", "កុម្ភៈ", "មីនា", "មេសា", "ឧសភា", "មិថុនា", "កក្កដា", "សីហា", "កញ្ញា", "តុលា", "វិច្ឆិកា", "ធ្នូ"]
# Units and signs after a number. The voice only knows Khmer, so "cm" or "%" would be skipped or read as letters.
UNITS = [(r"°\s?C\b", "អង្សាសេ"), (r"km\b", "គីឡូម៉ែត្រ"), (r"cm\b", "សង់ទីម៉ែត្រ"), (r"mm\b", "មីលីម៉ែត្រ"),
         (r"kg\b", "គីឡូក្រាម"), (r"ml\b", "មីលីលីត្រ"), (r"m\b", "ម៉ែត្រ"), (r"g\b", "ក្រាម"), (r"[lL]\b", "លីត្រ"),
         (r"%", "ភាគរយ"), (r"៛", "រៀល"), (r"\$", "ដុល្លារ")]
# Gemma sometimes leaves markdown, LaTeX dollars, emoji or zero-width spaces in a reply: none of it is spoken.
JUNK = re.compile(r"[\u200b-\u200d\ufeff*_`#]|[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF\uFE0F]")


def _num(n: str) -> str:
    return words_myriads(int(n)) or "សូន្យ"


def _decimal(m):
    whole, frac = m.group(1), m.group(2)
    tail = _num(frac) if not frac.startswith("0") else " ".join(_num(d) for d in frac)  # 2.5 / 0.05
    return f"{_num(whole)}ក្បៀស{tail}"


def _time(m):
    h, mm = int(m.group(2)), int(m.group(3))
    return f"ម៉ោង{_num(str(h))}" + (f" {_num(str(mm))}នាទី" if mm else "")


def for_speech(text):
    """Turn a reply into what the Khmer voice should actually say: numbers, fractions, dates, times, decimals, units
    and maths symbols spelled out in Khmer words; formatting junk removed; line breaks become pauses."""
    text = JUNK.sub("", text.translate(KH_DIGITS))
    text = re.sub(r"\$([^$\n]{1,60})\$", r"\1", text)  # LaTeX $6 - 2$
    text = re.sub(r"\s*\n+\s*", " ", text)
    text = re.sub(r"\bKELA\b", "កេឡា", text, flags=re.I)
    text = text.replace("▢", " ចន្លោះ ").replace(" ; ", ", ").replace(" - ", " − ")
    text = re.sub(r"(ទី\s*)?\b(\d{1,2})/(\d{1,2})/(\d{4})\b", lambda m: f"ទី{_num(m.group(2))} ខែ{MONTHS[int(m.group(3)) - 1]} ឆ្នាំ{_num(m.group(4))}"
                  if 1 <= int(m.group(3)) <= 12 else m.group(), text)  # a date, not a fraction
    text = re.sub(r"(ម៉ោង\s*)?\b(\d{1,2}):(\d{2})\b", _time, text)
    text = re.sub(r"\b\d{1,3}(?:,\d{3})+(?!\d)", lambda m: m.group().replace(",", ""), text)  # 1,000,000
    text = re.sub(r"\b(\d+)\.(\d+)\b", _decimal, text)
    for unit, word in UNITS:
        text = re.sub(r"(?<=\d)\s?" + unit, " " + word, text)
    text = re.sub(r"\$\s?(\d+)", r"\1 ដុល្លារ", text)  # $5
    text = FRACTION.sub(lambda m: f"{'ប៉ុន្មាន' if m.group(1) == '?' else words_myriads(int(m.group(1))) or 'សូន្យ'}ភាគ{words_myriads(int(m.group(2)))}", text)
    text = NUMBER.sub(lambda m: words_myriads(int(re.sub(r"\D", "", m.group()))), text.translate(KH_DIGITS))
    return re.sub(r"\s*([+−×÷=<>])\s*", lambda m: f" {SYMBOLS[m.group(1)][0]} ", text)
