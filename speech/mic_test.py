#!/usr/bin/env python3
"""Say something in Khmer and see exactly what the recogniser hears - no browser involved.

    .venv-speech/bin/python speech/mic_test.py            # MacBook mic, 5 s per try
    .venv-speech/bin/python speech/mic_test.py --mic 0 --seconds 7     # another input (--list-mics)
    .venv-speech/bin/python speech/mic_test.py --file some.wav   # test a recording instead of the mic

Needs the speech server running (npm run serve:speech). Every try is kept in var/mic-test/ (wav + what it heard),
so the recordings can be checked afterwards.
"""
import argparse, json, subprocess, sys, time, urllib.request, uuid
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "var/mic-test"
URL = "http://127.0.0.1:8100/v1/audio/transcriptions"  # --url http://127.0.0.1:8101/v1 = Qwen3-ASR server


def record(mic, seconds, path):
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "avfoundation", "-i", f":{mic}",
                    "-t", str(seconds), "-ac", "1", "-ar", "16000", str(path)], check=True)


def level(path):
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", "16000", "pipe:1"],
                         capture_output=True, check=True).stdout
    a = np.frombuffer(raw, np.float32)
    frames = a[: len(a) // 320 * 320].reshape(-1, 320)
    rms = np.sqrt((frames ** 2).mean(1) + 1e-12)
    db = 20 * np.log10(rms)
    loud = db > db.max() - 25
    return {"seconds": round(len(a) / 16000, 1), "peak": round(float(np.abs(a).max()), 3),
            "speech_db": round(float(db[loud].mean()), 1), "noise_db": round(float(np.percentile(db, 10)), 1),
            "speech_s": round(loud.sum() * 0.02, 1)}


COMPARE = []


def transcribe(path, url=None):
    boundary = uuid.uuid4().hex
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.wav\"\r\n"
            f"Content-Type: audio/wav\r\n\r\n").encode() + path.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(url or URL, body, {"Content-Type": f"multipart/form-data; boundary={boundary}"})
    return json.loads(urllib.request.urlopen(req, timeout=120).read())


def report(path):
    lv = level(path)
    out = transcribe(path)
    for other in COMPARE:  # --compare: the same recording through another server
        try:
            print(f"  {other.split(':')[-1].split('/')[0]:>6}: {transcribe(path, other).get('text') or '(nothing)'}")
        except Exception as e:
            print(f"  {other}: failed ({e})")
    conf = (out.get("confidence") or {}).get("score")
    warn = []
    if lv["peak"] < 0.05: warn.append("VERY QUIET - move closer / check the input device (--list-mics)")
    elif lv["peak"] > 0.99: warn.append("CLIPPING - too loud or too close")
    if lv["speech_db"] - lv["noise_db"] < 5: warn.append("NOISY - speech is barely louder than the background")
    if lv["speech_s"] < 0.5: warn.append("almost no speech detected")
    print(f"  {URL.split(':')[-1].split('/')[0]:>6}: {out.get('text') or '(nothing)'}")
    print(f"  audio : {lv['seconds']}s, peak {lv['peak']}, speech {lv['speech_db']} dB vs background {lv['noise_db']} dB"
          + (f", model confidence {conf:.2f}" if conf is not None else ""))
    for w in warn: print(f"  !! {w}")
    path.with_suffix(".json").write_text(json.dumps({"heard": out.get("text"), **lv, "confidence": conf}, ensure_ascii=False))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mic", default="MacBook Air Microphone"); ap.add_argument("--seconds", type=float, default=5)
    ap.add_argument("--file"); ap.add_argument("--list-mics", action="store_true")
    ap.add_argument("--url", help="STT server base, e.g. http://127.0.0.1:8101/v1 (Qwen3-ASR)")
    ap.add_argument("--compare", action="store_true", help="also run each recording through the other server (8100 CTC vs 8101 Qwen)")
    a = ap.parse_args()
    global URL
    if a.url:
        URL = a.url.rstrip("/") + "/audio/transcriptions"
    if a.compare:
        COMPARE.append("http://127.0.0.1:8101/v1/audio/transcriptions" if ":8100/" in URL else "http://127.0.0.1:8100/v1/audio/transcriptions")
    if a.list_mics:
        subprocess.run(["ffmpeg", "-hide_banner", "-f", "avfoundation", "-list_devices", "true", "-i", ""]); return
    try:
        urllib.request.urlopen(URL.replace("audio/transcriptions", "health"), timeout=3)
    except Exception:
        sys.exit("speech server is not running: start it with  npm run serve:speech")
    if a.file:
        return report(Path(a.file))
    OUT.mkdir(parents=True, exist_ok=True)
    print(f"Mic {a.mic}, {a.seconds:g} s per try. Recordings are kept in {OUT.relative_to(ROOT)}/")
    while True:
        said = input("\nType what you will say (optional), Enter = record, q = quit: ").strip()
        if said.lower() == "q": break
        path = OUT / f"{time.strftime('%H%M%S')}.wav"
        print(f"  ... speak now ({a.seconds:g} s)")
        record(a.mic, a.seconds, path)
        report(path)
        if said:
            meta = json.loads(path.with_suffix(".json").read_text()); meta["said"] = said
            path.with_suffix(".json").write_text(json.dumps(meta, ensure_ascii=False))


if __name__ == "__main__":
    main()
