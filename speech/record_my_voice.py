#!/usr/bin/env python3
"""Record YOUR voice reading Khmer sentences, so the recogniser can be fine-tuned on how you speak.

    .venv-speech/bin/python speech/record_my_voice.py                 # MacBook mic, KELA's own sentences
    .venv-speech/bin/python speech/record_my_voice.py --mic 0         # another input (list: see --list-mics)
    .venv-speech/bin/python speech/record_my_voice.py --list-mics

For each sentence:  Enter = start recording, Enter again = stop.
Then:  Enter = keep and go on,  p = play it back,  r = record again,  s = skip sentence,
       t = type your OWN sentence instead (your real questions are the most valuable data),  q = quit.

Writes data/asr/me/wav/*.wav (16 kHz mono) plus train.csv / val.csv (same columns finetune_asr.py reads).
Split is by sentence (~15% val), so validation CER measures sentences the model never trained on.
Safe to stop any time and run again: already-recorded sentences are skipped.
"""
import argparse, csv, json, random, re, subprocess, sys, zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_asr_synth as synth  # reuse its sentence lists and spoken-form reference text

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data/asr/me"


def split_of(ref):
    return "val" if zlib.crc32(ref.replace(" ", "").encode()) % 20 < 3 else "train"


def sentence_pool():
    texts = json.loads((ROOT / "data/asr/texts.json").read_text())
    pool = texts.get("general", []) + texts.get("child", []) + synth.TALK + texts.get("lesson", [])[:30]
    pool += [f"ហេតុអ្វីបានជា{w}" for w in synth.WHY]
    pool += [f"តើ{a}រស់នៅឯណា" for a in synth.ANIMALS[:10]] + [f"តើ{t}ជាអ្វី" for t in synth.THINGS[:10]]
    seen, out = set(), []
    for s in pool:
        ref = synth.reference(s)
        if ref and ref not in seen:
            seen.add(ref); out.append((s, ref))
    random.Random(7).shuffle(out)
    return out


def load_done():
    done = {}
    for split in ("train", "val"):
        p = OUT / f"{split}.csv"
        if p.exists():
            with open(p, newline="", encoding="utf-8") as f:
                for r in csv.DictReader(f):
                    done[r["reference_text"]] = r["audio_path"]
    return done


def append(split, wav_rel, ref):
    p = OUT / f"{split}.csv"
    new = not p.exists()
    with open(p, "a", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        if new:
            w.writerow(["audio_path", "reference_text", "category", "voice"])
        w.writerow([wav_rel, ref, "me", "me"])


def record(mic, path):
    input("   [Enter] to START speaking ")
    proc = subprocess.Popen(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "avfoundation", "-i", f":{mic}",
                             "-ac", "1", "-ar", "16000", str(path)], stdin=subprocess.PIPE)
    input("   ● recording…  [Enter] to STOP ")
    proc.communicate(b"q")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mic", default="1", help="avfoundation audio index (1 = MacBook Air Microphone here)")
    ap.add_argument("--list-mics", action="store_true")
    a = ap.parse_args()
    if a.list_mics:
        subprocess.run(["ffmpeg", "-hide_banner", "-f", "avfoundation", "-list_devices", "true", "-i", ""]); return

    (OUT / "wav").mkdir(parents=True, exist_ok=True)
    done = load_done()
    todo = [(s, r) for s, r in sentence_pool() if r not in done]
    n = len(done)
    print(f"{n} recorded so far, {len(todo)} sentences to go. Speak naturally, the way you normally ask. q = quit.\n")
    i = 0
    while i < len(todo):
        shown, ref = todo[i]
        print(f"[{n + 1}]  {shown}")
        if ref.replace(" ", "") != re.sub(r"[\s?？!។]", "", shown):
            print(f"      (say numbers as words: {ref})")
        cmd = input("   [Enter] record · s skip · t type your own · q quit: ").strip().lower()
        if cmd == "q":
            break
        if cmd == "s":
            i += 1; continue
        if cmd == "t":
            own = input("   type exactly what you will say (Khmer): ").strip()
            if not own:
                continue
            shown, ref = own, synth.reference(own)
            if ref in done:
                print("   already recorded that one."); continue
            todo.insert(i, (shown, ref))
        wav = OUT / "wav" / f"me_{zlib.crc32(ref.encode()):08x}.wav"
        while True:
            record(a.mic, wav)
            act = input("   [Enter] keep · p play · r redo · s discard: ").strip().lower()
            while act == "p":
                subprocess.run(["afplay", str(wav)])
                act = input("   [Enter] keep · p play · r redo · s discard: ").strip().lower()
            if act == "r":
                continue
            break
        if act == "s":
            wav.unlink(missing_ok=True)
        else:
            append(split_of(ref), f"wav/{wav.name}", ref)
            done[ref] = wav.name; n += 1
            print(f"   saved ({split_of(ref)})\n")
        i += 1
    print(f"\n{n} clips in {OUT}. Aim for 150+ (about 10 minutes of speech) before fine-tuning.")


if __name__ == "__main__":
    main()
