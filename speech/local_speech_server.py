#!/usr/bin/env python3
"""Local STT + TTS server exposing the OpenAI-style endpoints KELA's Node server calls. Replaces Gemini for speech.

    STT  Darayut/Omnilingual-ASR-Khm   Khmer CTC model (MIT), or your fine-tune of it (speech/finetune_asr.py)
    TTS  sengtha/khmer-tts-female-v2   female Khmer VITS voice, ONNX (CC-BY-SA 4.0: credit the DDD-Cambodia corpus)

    POST /v1/audio/transcriptions  free transcript (OpenAI-style) + "confidence" {tier, score, features} + decoder/model
    POST /v1/audio/verify          multipart file + text: does this transcript (e.g. Gemini's) fit the audio? (asr_service.verify)
    POST /v1/audio/match           multipart file + options (JSON list): which answer option the child said, scored
                                   against every way of saying it (see khm_asr.score_candidates); null = ask again
    POST /v1/audio/speech          WAV of the input text, numbers spelled out first

Setup (once; needs Python 3.12 because of fairseq2, and ffmpeg):
    brew install ffmpeg
    uv venv --python 3.12 .venv-speech
    uv pip install --python .venv-speech -r speech/requirements.txt
    uv pip install --python .venv-speech --no-deps omnilingual-asr==0.1.0

Run:
    .venv-speech/bin/python speech/local_speech_server.py --port 8100
    STT_CHECKPOINT=models/khm-asr-ft .venv-speech/bin/python speech/local_speech_server.py   # your fine-tune

Then in .env:  TALK_PIPELINE=modular  STT_PROVIDERS=local  TTS_PROVIDERS=local
               STT_BASE_URL=http://127.0.0.1:8100/v1  TTS_BASE_URL=http://127.0.0.1:8100/v1

Env: STT_DECODER / STT_LM / STT_CONFIDENCE / STT_VERIFY_MAX_COST (see speech/asr_service.py), STT_CHECKPOINT (HF repo id or local dir, default Darayut/Omnilingual-ASR-Khm), TTS_MODEL_ID (HF repo with
khmer_tts_v3.onnx + tts_meta.json, default sengtha/khmer-tts-female-v2), STT_MATCH_MIN_POSTERIOR (default 0.85: higher
= fewer wrong matches, more "say it again"), SPEECH_DEVICE (cpu | mps, default cpu; TTS always runs on CPU). Listens on 127.0.0.1 only; there is no authentication.
"""
import argparse, functools, json, os, struct, threading, time
from email import message_from_bytes
from email.policy import HTTP
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import asr_service, khm_asr, khmer_text

DEVICE = os.environ.get("SPEECH_DEVICE", "cpu")
_models, _lock = {}, threading.RLock()
SAVE_DIR = Path(os.environ["STT_SAVE_DIR"]) if os.environ.get("STT_SAVE_DIR") else None
if SAVE_DIR:
    SAVE_DIR.mkdir(parents=True, exist_ok=True)


def save_wav(path, samples, rate=16000):
    import numpy as np
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()
    path.write_bytes(b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16)
                     + b"data" + struct.pack("<I", len(pcm)) + pcm)

def stt_model():
    with _lock:
        if "stt" not in _models:
            _models["stt"] = khm_asr.load(os.environ.get("STT_CHECKPOINT") or None, DEVICE)[:2]
    return _models["stt"]

def service():
    with _lock:
        if "svc" not in _models:
            _models["svc"] = asr_service.AsrService.from_env(*stt_model())
    return _models["svc"]

def tts_model():
    with _lock:
        if "tts" not in _models:
            import onnxruntime as ort
            from huggingface_hub import hf_hub_download
            mid = os.environ.get("TTS_MODEL_ID", "sengtha/khmer-tts-female-v2")
            meta = json.load(open(hf_hub_download(mid, "tts_meta.json")))
            _models["tts"] = (ort.InferenceSession(hf_hub_download(mid, "khmer_tts_v3.onnx")), meta, {c: i for i, c in enumerate(meta["vocab"])})
    return _models["tts"]

@functools.lru_cache(maxsize=256)  # praise, question prompts and replayed hints repeat: ~0.3 s each -> instant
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

def wav_bytes(samples, rate):
    import numpy as np
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()
    h = b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16) + b"data" + struct.pack("<I", len(pcm))
    return h + pcm

class Handler(BaseHTTPRequestHandler):
    def _send(self, code, body, ctype="application/json"):
        self.send_response(code); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        if self.path.rstrip("/").endswith("/health"):
            svc = _models.get("svc")
            return self._send(200, json.dumps({"stt_loaded": "stt" in _models, "tts_loaded": "tts" in _models, "device": DEVICE,
                                               "decoder": svc.decoder_name if svc else None,
                                               "confidence": svc.conf.describe() if svc and svc.conf else None}).encode())
        self._send(404, b'{"error":"not found"}')

    def do_POST(self):
        try:
            if self.path.endswith(("/audio/transcriptions", "/audio/match", "/audio/verify")):
                body = self.rfile.read(int(self.headers["Content-Length"]))
                msg = message_from_bytes(b"Content-Type: " + self.headers["Content-Type"].encode() + b"\r\n\r\n" + body, policy=HTTP)
                fields = {p.get_param("name", header="content-disposition"): p.get_payload(decode=True) for p in msg.iter_parts()}
                audio = khm_asr.decode_audio(fields["file"])
                model, tok = stt_model()
                svc = service()
                with _lock:  # one inference at a time; the model is not thread-safe
                    if self.path.endswith("/audio/verify"):
                        out = svc.verify(audio, fields["text"].decode("utf-8"))
                        return self._send(200, json.dumps(out, ensure_ascii=False).encode())
                    rec = svc.recognize(audio, with_confidence=self.path.endswith("/audio/transcriptions"))
                    rec.pop("_log_probs", None)
                    text = rec["text"]
                    if SAVE_DIR:  # debugging only (STT_SAVE_DIR): keep exactly what the model heard + what it wrote
                        stem = SAVE_DIR / (time.strftime("%H%M%S") + f"-{time.time_ns() % 10**6:06d}")
                        save_wav(stem.with_suffix(".wav"), audio)
                        stem.with_suffix(".json").write_text(json.dumps({"text": text, "seconds": round(len(audio) / 16000, 2),
                                                                         "peak": round(float(abs(audio).max()), 3) if len(audio) else 0,
                                                                         "confidence": rec.get("confidence")}, ensure_ascii=False))
                    if self.path.endswith("/audio/transcriptions"):
                        return self._send(200, json.dumps(rec, ensure_ascii=False).encode())
                    options = json.loads(fields["options"])
                    index, posterior = khm_asr.score_candidates(model, tok, audio, [khmer_text.spoken_forms(o, i) for i, o in enumerate(options)])
                return self._send(200, json.dumps({"text": text, "option_index": index, "posterior": [round(p, 3) for p in posterior]}, ensure_ascii=False).encode())
            if self.path.endswith("/audio/speech"):
                req = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                with _lock:
                    audio = synthesize(req["input"])
                return self._send(200, audio, "audio/wav")
            self._send(404, b'{"error":"not found"}')
        except Exception as e:  # report, never crash the server
            self._send(500, json.dumps({"error": str(e)}).encode())

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--port", type=int, default=8100); a = ap.parse_args()
    t0 = time.time(); stt_model(); service(); tts_model()  # load up front so the first child request is not the slow one
    print(f"models loaded in {time.time() - t0:.0f}s on {DEVICE}; local speech server on http://127.0.0.1:{a.port}/v1", flush=True)
    ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()
