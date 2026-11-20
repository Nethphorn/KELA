#!/usr/bin/env python3
"""Synthetic training audio for the Khmer speech recogniser: the words a child says to KELA, spoken by two Khmer TTS
voices and roughened to sound less like a studio.

    node scripts/export-asr-text.mjs > data/asr/texts.json
    .venv-speech/bin/python speech/build_asr_synth.py            # -> data/asr/synth/{wav/, train.csv, val.csv, test.csv}

Why synthetic: there are no recordings of children yet. The recogniser mishears exactly the words KELA needs most
(បូក -> "បូប", ប៉ុន្មាន, ដំរី, number words), and a TTS voice can say every one of them as often as needed.
What it can NOT teach is how real children sound - pitch shift (+0..5 semitones) is only a rough stand-in. So:
  - finetune_asr.py mixes in real human speech (FLEURS) and refuses a checkpoint that got worse on held-out real
    speech (--guard), so the recogniser cannot trade real-world accuracy for TTS accuracy;
  - children's recordings, with consent, remain the real fix: add them to --train when you have them.

Sentences: lesson questions, answer options, the hand-written general questions, the child-message pools, plus
templates (sums, comparisons, fractions, animals, nature, everyday talk). Split by sentence (hash): ~10% val, ~10% test,
so val/test sentences are never heard in training. References are the text as spoken (numbers as Khmer words, which is
what the TTS says), without punctuation.
"""
import argparse, csv, json, random, re, zlib
from pathlib import Path

import numpy as np

import khmer_text

ROOT = Path(__file__).resolve().parents[1]
SR = 16_000
PUNCT = re.compile(r"[?？!！។៕,，.:;\"'“”()\[\]{}…–—]+")


def reference(text: str) -> str:
    spoken = khmer_text.for_speech(text)
    return re.sub(r"\s+", " ", PUNCT.sub(" ", spoken)).strip()


def split_of(ref: str) -> str:
    h = zlib.crc32(ref.replace(" ", "").encode()) % 20
    return "test" if h < 2 else "val" if h < 4 else "train"


# ---------- sentences ----------
ANIMALS = "ដំរី ឆ្មា ឆ្កែ មាន់ ទា ត្រី គោ ក្របី សេះ ស្វា ខ្លា តោ ពស់ អណ្តើក ក្ងាន ជ្រូក ពពែ កង្កែប មេអំបៅ ស្រមោច ឃ្មុំ ទន្សាយ ក្រពើ សត្វស្លាប".split()
THINGS = "ព្រះអាទិត្យ ព្រះច័ន្ទ ផ្កាយ ពពក ឥន្ទធនូ ភ្នំ ទន្លេ សមុទ្រ កុំព្យូទ័រ ទូរស័ព្ទ យន្តហោះ ឡាន កង់ សៀវភៅ សាលារៀន មន្ទីរពេទ្យ ដើមឈើ ផ្កា ទឹកកក ភ្លើង ភ្លៀង ខ្យល់ ផែនដី".split()
COLORS = "ក្រហម ខៀវ បៃតង លឿង ស ខ្មៅ ស្វាយ ទឹកក្រូច ផ្កាឈូក".split()
WHY = ["មេឃពណ៌ខៀវ", "មានភ្លៀង", "មានផ្គរលាន់", "ព្រះច័ន្ទភ្លឺនៅពេលយប់", "ស្លឹកឈើពណ៌បៃតង", "ទឹកសមុទ្រប្រៃ", "មានខ្យល់",
       "យើងត្រូវដេក", "យើងត្រូវញ៉ាំបន្លែ", "ផ្កាយភ្លឺ", "យើងត្រូវដុសធ្មេញ", "យើងត្រូវរៀន", "ទឹកកករលាយ", "ត្រីរស់នៅក្នុងទឹក"]
TALK = ["អរគុណ", "បាទ", "ចាស", "ទេ", "ម្តងទៀត", "និយាយម្តងទៀត", "ខ្ញុំមិនយល់ទេ", "ខ្ញុំយល់ហើយ", "ល្អណាស់", "លាហើយ",
        "តើអ្នកជានរណា", "តើអ្នកឈ្មោះអ្វី", "តើអ្នកសុខសប្បាយទេ", "ខ្ញុំសុខសប្បាយ", "ប្រាប់រឿងនិទានមួយមក", "ច្រៀងចម្រៀងមួយ",
        "ខ្ញុំឃ្លានហើយ", "ខ្ញុំចង់លេង", "ជួយពន្យល់ម្តងទៀត", "និយាយយឺតៗបន្តិច", "ខ្ញុំមិនដឹងទេ", "តើត្រូវឬខុស", "សួស្តី",
        "អរុណសួស្តី", "ខ្ញុំរៀនចប់ហើយ", "តើយើងរៀនអ្វីថ្ងៃនេះ", "ខ្ញុំចូលចិត្តគណិតវិទ្យា"]
LETTERS = "ក ខ គ ឃ".split()


def templates(rng: random.Random) -> list[str]:
    n = lambda hi: rng.randint(0, hi)
    out = []
    for _ in range(70):
        a, b = n(rng.choice([10, 20, 100, 1000])), n(rng.choice([10, 20, 100]))
        out += [f"{a} បូក {b} ស្មើប៉ុន្មាន", f"{max(a, b)} ដក {min(a, b)} ស្មើប៉ុន្មាន"]
    for _ in range(30):
        a, b = n(12), n(12)
        out += [f"{a} គុណនឹង {b} ស្មើប៉ុន្មាន", f"តើ {a} និង {b} មួយណាធំជាង"]
    for _ in range(25):
        a, b = n(100000), n(100000)
        out += [f"តើ {a} ធំជាង {b} ទេ", f"ចម្លើយគឺ {n(1000)}", f"ខ្ញុំគិតថា {n(100)}"]
    for _ in range(30):
        d = rng.randint(2, 9); a, b = rng.randint(1, d), rng.randint(1, d)
        out += [f"{a}/{d} បូក {b}/{d} ស្មើប៉ុន្មាន", f"តើ {a}/{d} ធំជាង {b}/{d} ទេ"]
    for _ in range(15):
        a = n(50)
        out.append(f"រាប់ពី {a} ដល់ {a + rng.randint(3, 10)}")
    for x in ANIMALS:
        out += [f"តើ{x}ញ៉ាំអ្វី", f"តើ{x}រស់នៅឯណា", f"ប្រាប់ខ្ញុំអំពី{x}", f"{x}មានជើងប៉ុន្មាន"]
    for x in THINGS:
        out += [f"តើ{x}ជាអ្វី", f"ហេតុអ្វីបានជាមាន{x}"]
    for x in COLORS:
        out += [f"តើអ្នកចូលចិត្តពណ៌{x}ទេ", f"ខ្ញុំចូលចិត្តពណ៌{x}"]
    out += [f"ហេតុអ្វីបានជា{x}" for x in WHY] + TALK + [f"ខ្ញុំជ្រើសរើស {x}" for x in LETTERS] + [f"ចម្លើយ {x}" for x in LETTERS]
    return out


# ---------- voices ----------
class Voices:
    def __init__(self):
        import onnxruntime as ort
        import torch
        from huggingface_hub import hf_hub_download
        from transformers import AutoTokenizer, VitsModel
        meta = json.load(open(hf_hub_download("sengtha/khmer-tts-female-v2", "tts_meta.json")))
        self.f_sess = ort.InferenceSession(hf_hub_download("sengtha/khmer-tts-female-v2", "khmer_tts_v3.onnx"))
        self.f_ids = {c: i for i, c in enumerate(meta["vocab"])}
        self.f_blank, self.f_rate = self.f_ids[meta["blank"]], meta["sample_rate"]
        self.mms, self.mms_tok, self.torch = VitsModel.from_pretrained("facebook/mms-tts-khm"), AutoTokenizer.from_pretrained("facebook/mms-tts-khm"), torch

    def female(self, spoken, rng):
        ids = [self.f_blank]
        for ch in spoken:
            if ch in self.f_ids:
                ids += [self.f_ids[ch], self.f_blank]
        wave = self.f_sess.run(None, {"x": np.array([ids], np.int64), "x_lengths": np.array([len(ids)], np.int64)})[0]
        return np.asarray(wave, np.float32).squeeze(), self.f_rate

    def mms_voice(self, spoken, rng):
        self.mms.speaking_rate = rng.uniform(0.85, 1.2)
        self.mms.noise_scale = rng.uniform(0.5, 0.8)
        self.torch.manual_seed(rng.randint(0, 2**31))
        with self.torch.no_grad():
            wave = self.mms(**self.mms_tok(spoken, return_tensors="pt")).waveform
        return wave.squeeze().numpy().astype(np.float32), self.mms.config.sampling_rate


def roughen(wave, rate, rng):
    """Resample to 16 kHz, then speed / child-like pitch / room / noise / level, each at random."""
    import librosa
    from scipy.signal import fftconvolve
    wave = librosa.resample(wave, orig_sr=rate, target_sr=SR) if rate != SR else wave
    if rng.random() < 0.6:
        wave = librosa.effects.time_stretch(wave, rate=rng.uniform(0.85, 1.15))
    if rng.random() < 0.7:  # children speak higher
        wave = librosa.effects.pitch_shift(wave, sr=SR, n_steps=rng.uniform(1.0, 5.0))
    if rng.random() < 0.3:  # a small room
        rt = rng.uniform(0.1, 0.4)
        t = np.arange(int(rt * SR)) / SR
        ir = np.random.default_rng(rng.randint(0, 2**31)).standard_normal(len(t)) * np.exp(-6.9 * t / rt)
        ir[0] = 1.0
        wave = fftconvolve(wave, ir.astype(np.float32))[: len(wave)]
    pad = lambda: np.zeros(int(rng.uniform(0.1, 0.5) * SR), np.float32)
    wave = np.concatenate([pad(), wave, pad()])
    if rng.random() < 0.7:  # fan, street, classroom hiss
        noise = np.random.default_rng(rng.randint(0, 2**31)).standard_normal(len(wave)).astype(np.float32)
        if rng.random() < 0.5:  # pinkish
            noise = np.cumsum(noise); noise -= np.convolve(noise, np.ones(64) / 64, "same")
        snr = rng.uniform(8, 30)
        p = np.mean(wave ** 2) + 1e-9
        wave = wave + noise * np.sqrt(p / (10 ** (snr / 10)) / (np.mean(noise ** 2) + 1e-9))
    wave = wave / (np.max(np.abs(wave)) + 1e-9) * rng.uniform(0.3, 0.95)
    return wave.astype(np.float32)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--texts", type=Path, default=ROOT / "data/asr/texts.json")
    ap.add_argument("--out", type=Path, default=ROOT / "data/asr/synth")
    ap.add_argument("--max-options", type=int, default=100, help="answer options are long digit strings: keep a sample")
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    import soundfile as sf
    rng = random.Random(a.seed)
    src = json.loads(a.texts.read_text())
    options = rng.sample(src["options"], min(a.max_options, len(src["options"])))
    # (sentence, category, clips per sentence): what a child says in conversation gets both voices
    items = ([(t, "general", 2) for t in src["general"]] + [(t, "child", 2) for t in src["child"]]
             + [(t, "lesson", 1) for t in src["lesson"]] + [(t, "options", 1) for t in options]
             + [(t, "template", 1) for t in templates(rng)])
    seen, todo = set(), []
    for text, cat, k in items:
        ref = reference(text)
        if ref and ref not in seen:
            seen.add(ref); todo.append((text, ref, cat, k))
    voices = Voices()
    (a.out / "wav").mkdir(parents=True, exist_ok=True)
    rows = {"train": [], "val": [], "test": []}
    for i, (text, ref, cat, k) in enumerate(todo):
        split = split_of(ref)
        spoken = khmer_text.for_speech(text)
        picks = ["female", "mms"] if k == 2 else [rng.choice(["female", "mms"])]
        for voice in picks:
            wave, rate = (voices.female if voice == "female" else voices.mms_voice)(spoken, rng)
            if len(wave) < 0.2 * rate:
                continue
            name = f"wav/{i:05d}_{voice}.wav"
            sf.write(a.out / name, roughen(wave, rate, rng), SR, subtype="PCM_16")
            rows[split].append({"audio_path": name, "reference_text": ref, "category": cat, "voice": voice})
        if i % 100 == 0:
            print(f"{i}/{len(todo)}", flush=True)
    for split, r in rows.items():
        with open(a.out / f"{split}.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, ["audio_path", "reference_text", "category", "voice"]); w.writeheader(); w.writerows(r)
        print(split, len(r), "clips", {c: sum(x["category"] == c for x in r) for c in ("general", "child", "lesson", "options", "template")})


if __name__ == "__main__":
    main()
