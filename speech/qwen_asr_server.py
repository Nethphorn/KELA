#!/usr/bin/env python3
"""Speech-to-text server for seanghay/Qwen3-ASR-0.6B-Khmer (Apache-2.0; Qwen3-ASR-0.6B fine-tuned on ~700 h of
DDD-Cambodia Khmer speech). Same OpenAI-style endpoint as speech/local_speech_server.py, so the Node app only
needs STT_TRANSCRIBE_URL pointed here; TTS, /audio/match and /audio/verify stay on the local speech server (8100).

    npm run serve:qwen-asr                       # = .venv-qwenasr/bin/python speech/qwen_asr_server.py --port 8101

    POST /v1/audio/transcriptions   multipart "file" (any format ffmpeg reads) -> {"text", "decoder", "model", "confidence": null}
    GET  /v1/health

Runs in its own venv (.venv-qwenasr: pip install qwen-asr) because qwen-asr needs a newer torch/transformers than
fairseq2 in .venv-speech. confidence is null: this model has no calibrated confidence yet, so the app's fallback
logic treats it like any OpenAI-style server (see lib/asr-fallback.js).

Env: QWEN_ASR_MODEL (default seanghay/Qwen3-ASR-0.6B-Khmer, or a fine-tune: models/qwen-asr-kela-v1/merged), QWEN_ASR_DEVICE (mps|cpu, default mps),
     STT_SAVE_DIR (debug: keep every clip + transcript).
"""
import argparse, json, os, struct, subprocess, sys, threading, time
from email import message_from_bytes
from email.policy import HTTP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import qwen_khmer  # noqa: E402  (Khmer-forced prompt, silence gate, repetition guard - shared with eval + training)

MODEL_ID = os.environ.get("QWEN_ASR_MODEL", "seanghay/Qwen3-ASR-0.6B-Khmer")
DEVICE = os.environ.get("QWEN_ASR_DEVICE", "mps")
SR = 16000
SAVE_DIR = Path(os.environ["STT_SAVE_DIR"]) if os.environ.get("STT_SAVE_DIR") else None
_model, _lock = None, threading.Lock()


def load():
    global _model
    if _model is None:
        _model = qwen_khmer.load(MODEL_ID, DEVICE)  # float16 on MPS: measured fastest on Apple silicon
        t = np.linspace(0, 1, SR, dtype=np.float32)
        qwen_khmer.transcribe(_model, 0.3 * np.sin(2 * np.pi * 220 * t) * (t < 0.6))  # warm-up: first call compiles kernels
    return _model


# Board microphone clean-up (INMP441: quiet, hiss and hum). Set ASR_CLEAN=0 to feed the raw audio to the model.
CLEAN_FILTER = os.environ.get("ASR_CLEAN_FILTER") or ("anull" if os.environ.get("ASR_CLEAN") == "0" else
    "highpass=f=120,lowpass=f=7000,afftdn=nr=18:nf=-45:tn=1,dynaudnorm=f=200:g=11:p=0.95:m=30:s=12,alimiter=limit=0.95")


def decode_audio(raw: bytes) -> np.ndarray:
    out = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", "pipe:0", "-af", CLEAN_FILTER, "-f", "f32le", "-ac", "1", "-ar", str(SR), "pipe:1"],
                         input=raw, capture_output=True)
    if out.returncode:
        raise ValueError("could not decode audio: " + out.stderr.decode(errors="replace")[:200])
    return np.frombuffer(out.stdout, np.float32).copy()


def save_wav(path, samples):
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()
    path.write_bytes(b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, SR, SR * 2, 2, 16)
                     + b"data" + struct.pack("<I", len(pcm)) + pcm)


def transcribe(audio: np.ndarray) -> str:
    with _lock:  # one inference at a time on the GPU
        return qwen_khmer.transcribe(load(), audio)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _send(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        if self.path.rstrip("/").endswith("/health"):
            return self._send(200, {"stt_loaded": _model is not None, "model": MODEL_ID, "device": DEVICE})
        self._send(404, {"error": "not found"})

    def do_POST(self):
        if not self.path.endswith("/audio/transcriptions"):
            return self._send(404, {"error": "not found (this server only transcribes; TTS/match/verify are on the local speech server)"})
        try:
            body = self.rfile.read(int(self.headers["Content-Length"]))
            msg = message_from_bytes(b"Content-Type: " + self.headers["Content-Type"].encode() + b"\r\n\r\n" + body, policy=HTTP)
            fields = {p.get_param("name", header="content-disposition"): p.get_payload(decode=True) for p in msg.iter_parts()}
            t_req = time.perf_counter()
            audio = decode_audio(fields["file"])
            t0 = time.perf_counter()
            text = transcribe(audio)
            ms = round((time.perf_counter() - t0) * 1000)
            print(f"{time.strftime('%H:%M:%S')} {len(audio) / SR:4.1f}s -> model {ms} ms (decode {round((t0 - t_req) * 1000)} ms) | {text}", flush=True)
            if SAVE_DIR:
                stem = SAVE_DIR / (time.strftime("%H%M%S") + f"-{time.time_ns() % 10**6:06d}")
                save_wav(stem.with_suffix(".wav"), audio)
                stem.with_suffix(".json").write_text(json.dumps({"text": text, "seconds": round(len(audio) / SR, 2), "ms": ms,
                                                                 "peak": round(float(np.abs(audio).max()), 3) if len(audio) else 0}, ensure_ascii=False))
            self._send(200, {"text": text, "decoder": "qwen3-asr", "model": MODEL_ID, "confidence": None})
        except Exception as e:  # report, never crash the server
            self._send(500, {"error": str(e)})


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--port", type=int, default=8101); a = ap.parse_args()
    if SAVE_DIR:
        SAVE_DIR.mkdir(parents=True, exist_ok=True)
    t0 = time.time(); load()
    print(f"{MODEL_ID} loaded in {time.time() - t0:.0f}s on {DEVICE}; Qwen ASR server on http://127.0.0.1:{a.port}/v1", flush=True)
    ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()
