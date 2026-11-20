#!/usr/bin/env python3
"""Serve YOUR merged, fine-tuned Gemma to KELA through an OpenAI-compatible API (no Gemini involved).

    pip install torch transformers accelerate          # CPU works; a GPU is faster
    python serve/gemma_server.py --model models/kela-gemma-16bit --port 8200

KELA's Node server then talks to it with  TUTOR_BACKEND=openai-compatible  GEMMA_BASE_URL=http://127.0.0.1:8200/v1
GEMMA_MODEL=kela-gemma.  Endpoints: GET /health, GET /v1/models, POST /v1/chat/completions (no streaming).

Prompts are formatted with the model folder's own chat_template (Gemma folds the system message into the first
user turn), generation stops on the eos ids in generation_config.json (<eos>, <end_of_turn>). Binds to 127.0.0.1 only
and has no authentication: keep it behind your firewall, or set --api-key.
"""
import argparse, json, os, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(__file__))
from check_merged_model import check  # noqa: E402

STATE = {}
LOCK = threading.Lock()  # one generation at a time: the model is not thread-safe

def load(folder, dtype_name):
    problems = check(folder)["problems"]
    if problems:
        sys.exit("Cannot serve this folder:\n - " + "\n - ".join(problems))
    import torch
    from transformers import AutoConfig, AutoModelForCausalLM, AutoTokenizer, GenerationConfig
    cfg = AutoConfig.from_pretrained(folder)
    if getattr(cfg, "quantization_config", None):      # leftover from QLoRA training; weights are full precision
        cfg.quantization_config = None
    cuda = torch.cuda.is_available()
    dtype = {"auto": torch.bfloat16 if cuda else torch.float32, "float32": torch.float32, "bfloat16": torch.bfloat16, "float16": torch.float16}[dtype_name]
    tok = AutoTokenizer.from_pretrained(folder)
    model = AutoModelForCausalLM.from_pretrained(folder, config=cfg, dtype=dtype).eval()
    if cuda:
        model.to("cuda")
    gen = GenerationConfig.from_pretrained(folder)
    STATE.update(tok=tok, model=model, gen=gen, torch=torch, device="cuda" if cuda else "cpu", dtype=str(dtype))
    print(f"loaded {folder} on {STATE['device']} as {dtype}")

def generate(messages, max_tokens, temperature, top_p):
    torch, tok, model, gen = STATE["torch"], STATE["tok"], STATE["model"], STATE["gen"]
    # Gemma's template requires user/assistant alternation; fold a leading system message into it as the template does.
    ids = tok.apply_chat_template(messages, add_generation_prompt=True, return_tensors="pt", return_dict=True)
    ids = {k: v.to(model.device) for k, v in ids.items()}
    n_in = ids["input_ids"].shape[1]
    if n_in > 6000:
        raise ValueError(f"prompt too long ({n_in} tokens)")
    kwargs = dict(max_new_tokens=max(1, min(int(max_tokens), 512)), use_cache=True, pad_token_id=gen.pad_token_id, eos_token_id=gen.eos_token_id)
    if temperature and temperature > 0:
        kwargs.update(do_sample=True, temperature=float(temperature), top_p=float(top_p or gen.top_p or 0.95), top_k=gen.top_k or 64)
    else:
        kwargs.update(do_sample=False)
    with LOCK, torch.no_grad():
        out = model.generate(**ids, **kwargs)
    new = out[0][n_in:]
    text = tok.decode(new, skip_special_tokens=True).strip()
    return text, n_in, int(new.shape[0])

class Handler(BaseHTTPRequestHandler):
    api_key = None
    model_name = "kela-gemma"

    def _json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)

    def _authorised(self):
        return not self.api_key or self.headers.get("Authorization") == f"Bearer {self.api_key}"

    def do_GET(self):
        if self.path == "/health":
            return self._json(200, {"ok": True, "device": STATE.get("device"), "dtype": STATE.get("dtype")})
        if self.path.rstrip("/") == "/v1/models":
            return self._json(200, {"object": "list", "data": [{"id": self.model_name, "object": "model", "owned_by": "local"}]})
        self._json(404, {"error": {"message": "not found"}})

    def do_POST(self):
        if not self._authorised():
            return self._json(401, {"error": {"message": "bad api key"}})
        if not self.path.rstrip("/").endswith("/chat/completions"):
            return self._json(404, {"error": {"message": "not found"}})
        try:
            req = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0"))) or b"{}")
            msgs = req.get("messages")
            if not isinstance(msgs, list) or not msgs or any(not isinstance(m, dict) or m.get("role") not in ("system", "user", "assistant") or not isinstance(m.get("content"), str) for m in msgs):
                return self._json(400, {"error": {"message": "messages must be a non-empty list of {role, content:string}"}})
            t0 = time.time()
            text, n_in, n_out = generate(msgs, req.get("max_tokens", 200), req.get("temperature", 0.4), req.get("top_p"))
            self._json(200, {"id": f"chatcmpl-{int(t0*1000)}", "object": "chat.completion", "created": int(t0), "model": self.model_name,
                             "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
                             "usage": {"prompt_tokens": n_in, "completion_tokens": n_out, "total_tokens": n_in + n_out}, "latency_ms": int((time.time() - t0) * 1000)})
        except ValueError as e:      # includes the chat template's alternation error
            self._json(400, {"error": {"message": str(e)}})
        except Exception as e:       # never crash the server
            self._json(500, {"error": {"message": f"{type(e).__name__}: {e}"}})

    def log_message(self, fmt, *args):
        pass

if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default=os.environ.get("MODEL_DIR", "models/kela-gemma-16bit"))
    ap.add_argument("--port", type=int, default=8200)
    ap.add_argument("--name", default="kela-gemma", help="model id reported to clients (= GEMMA_MODEL)")
    ap.add_argument("--dtype", default="auto", choices=["auto", "float32", "bfloat16", "float16"])
    ap.add_argument("--api-key", default=os.environ.get("GEMMA_API_KEY"))
    a = ap.parse_args()
    load(a.model, a.dtype)
    Handler.api_key, Handler.model_name = a.api_key, a.name
    print(f"KELA Gemma server on http://127.0.0.1:{a.port}/v1  (GEMMA_MODEL={a.name})")
    ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()
