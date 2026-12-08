#!/usr/bin/env python3
"""TTS-only Khmer speech server (no torch / fairseq2 / ASR), for machines that only need the board to speak.

Same endpoint as speech/local_speech_server.py:  POST /v1/audio/speech  {"input": "..."}  -> WAV.
Voice: sengtha/khmer-tts-female-v2 (ONNX, CPU, CC-BY-SA 4.0: credit the DDD-Cambodia corpus).

  pip install onnxruntime numpy huggingface_hub
  python speech/tts_server.py --port 8100

.env:  TTS_PROVIDERS=local   TTS_BASE_URL=http://127.0.0.1:8100/v1
Listens on 127.0.0.1 only; there is no authentication.
"""
import argparse, functools, json, os, struct, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import khmer_text

_models, _lock = {}, threading.RLock()


def tts_model():
    with _lock:
        if "tts" not in _models:
            import onnxruntime as ort
            from huggingface_hub import hf_hub_download
            mid = os.environ.get("TTS_MODEL_ID", "sengtha/khmer-tts-female-v2")
            meta = json.load(open(hf_hub_download(mid, "tts_meta.json")))
            _models["tts"] = (ort.InferenceSession(hf_hub_download(mid, "khmer_tts_v3.onnx")), meta, {c: i for i, c in enumerate(meta["vocab"])})
    return _models["tts"]


def wav_bytes(samples, rate):
    import numpy as np
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()
    h = b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16) + b"data" + struct.pack("<I", len(pcm))
    return h + pcm


@functools.lru_cache(maxsize=256)
def synthesize(text):
    import numpy as np
    sess, meta, ids_of = tts_model()
    blank = ids_of[meta["blank"]]
    ids = [blank]  # the voice was trained with a blank between every grapheme
    for ch in khmer_text.for_speech(text):
        if ch in ids_of:
            ids += [ids_of[ch], blank]
    wave = sess.run(None, {"x": np.array([ids], np.int64), "x_lengths": np.array([len(ids)], np.int64)})[0]
    return wav_bytes(np.asarray(wave).squeeze(), meta["sample_rate"])


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, body, ctype="application/json"):
        self.send_response(code); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        if self.path.rstrip("/").endswith("/health"):
            return self._send(200, json.dumps({"tts_loaded": "tts" in _models, "stt_loaded": False}).encode())
        self._send(404, b'{"error":"not found"}')

    def do_POST(self):
        try:
            if self.path.endswith("/audio/speech"):
                req = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                with _lock:
                    audio = synthesize(req["input"])
                return self._send(200, audio, "audio/wav")
            self._send(404, b'{"error":"not found"}')
        except Exception as e:  # report, never crash the server
            self._send(500, json.dumps({"error": str(e)}).encode())

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--port", type=int, default=8100); a = ap.parse_args()
    t0 = time.time(); tts_model()
    print(f"TTS model loaded in {time.time() - t0:.0f}s; Khmer TTS server on http://127.0.0.1:{a.port}/v1", flush=True)
    ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()
