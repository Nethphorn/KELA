#!/usr/bin/env python3
"""Inspect a merged Gemma folder WITHOUT loading it (standard library only).

    python serve/check_merged_model.py models/kela-gemma-16bit

Reports what the folder contains and the problems that most often break serving:
  * missing weights / tokenizer files
  * a bitsandbytes `quantization_config` left in config.json although the weights are full precision (or the reverse)
  * weights that are genuinely 4-bit (LoRA merged into a quantised model = lossy; re-merge into 16-bit weights)
  * `use_cache: false` in config.json (makes generation very slow; the server overrides it)
Exit code 1 if something blocks serving.
"""
import json, os, struct, sys

REQUIRED = ["config.json", "tokenizer.json", "tokenizer_config.json"]

def safetensors_summary(path):
    with open(path, "rb") as f:
        (n,) = struct.unpack("<Q", f.read(8))
        header = json.loads(f.read(n))
    header.pop("__metadata__", None)
    dtypes = {}
    for name, t in header.items():
        dtypes[t["dtype"]] = dtypes.get(t["dtype"], 0) + 1
    quantised = any(k.endswith((".absmax", ".quant_map", ".quant_state.bitsandbytes__nf4", ".quant_state.bitsandbytes__fp4")) or ".quant_state" in k for k in header)
    return {"tensors": len(header), "dtypes": dtypes, "bnb_quantised": quantised, "has_lm_head": "lm_head.weight" in header,
            "names_sample": list(header)[:3]}

def check(folder):
    problems, notes = [], []
    files = sorted(os.listdir(folder)) if os.path.isdir(folder) else []
    if not files:
        return {"problems": [f"{folder} does not exist or is empty"], "notes": []}
    for r in REQUIRED:
        if r not in files:
            problems.append(f"missing {r}")
    tok_cfg = json.load(open(os.path.join(folder, "tokenizer_config.json"))) if "tokenizer_config.json" in files else {}
    if "chat_template.jinja" not in files and "chat_template" not in tok_cfg:
        notes.append("no chat template found; the tokenizer's default will be used (check replies carefully)")
    weights = [f for f in files if f.endswith(".safetensors")]
    if not weights:
        problems.append("no *.safetensors weight files in the folder (config/tokenizer alone are not a model)")
    cfg = json.load(open(os.path.join(folder, "config.json"))) if "config.json" in files else {}
    summaries = [safetensors_summary(os.path.join(folder, w)) for w in weights]
    real_quant = any(s["bnb_quantised"] for s in summaries)
    cfg_quant = "quantization_config" in cfg
    if cfg_quant and weights and not real_quant:
        notes.append("config.json has quantization_config but the weights are NOT bitsandbytes-quantised; the server removes it when loading")
    if real_quant:
        problems.append("weights are bitsandbytes 4-bit: merging a LoRA into a quantised model is lossy and cannot run on CPU. "
                        "Re-merge the adapter into the 16-bit base model (PeftModel.from_pretrained(base_16bit).merge_and_unload()) and save again")
    if cfg.get("use_cache") is False:
        notes.append("config.json has use_cache=false; harmless, the server forces use_cache=true for fast generation")
    if cfg.get("model_type") == "gemma4":
        problems.append("config.json is the multimodal Gemma 4 config but only text weights are present: "
                        "run serve/export_gemma4_text.py on this folder first")
    elif cfg.get("model_type") not in ("gemma3_text", "gemma4_text"):
        notes.append(f"model_type is {cfg.get('model_type')!r}, expected 'gemma3_text' or 'gemma4_text'")
    total_params = None
    if cfg.get("hidden_size") == 1152 and cfg.get("num_hidden_layers") == 26:
        notes.append("architecture matches Gemma 3 1B (hidden 1152, 26 layers)")
    return {"files": files, "weights": summaries, "config_dtype": cfg.get("dtype"), "problems": problems, "notes": notes}

if __name__ == "__main__":
    folder = sys.argv[1] if len(sys.argv) > 1 else "models/kela-gemma-16bit"
    r = check(folder)
    print(json.dumps(r, indent=2))
    print("\nBLOCKING PROBLEMS:" if r["problems"] else "\nNo blocking problems found.")
    for p in r["problems"]: print(" -", p)
    sys.exit(1 if r["problems"] else 0)
