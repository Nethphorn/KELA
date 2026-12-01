#!/usr/bin/env python3
"""Turn the output of `mlx_lm fuse --dequantize` (Gemma 4 E2B + KELA LoRA) into a plain Hugging Face text model
that transformers / vLLM load on Linux + CUDA. Standard library only; edits the folder IN PLACE, no extra disk.

    .venv-mlx/bin/python -m mlx_lm fuse --model mlx-community/gemma-4-e2b-it-4bit \
        --adapter-path models/kela-gemma4-lora-v4 --dequantize --save-path models/kela-gemma4-v4-fused
    python3 serve/export_gemma4_text.py models/kela-gemma4-v4-fused

Why: mlx_lm keeps the multimodal config (Gemma4ForConditionalGeneration, with audio/vision configs) but saves only
the language-model weights, under MLX names `language_model.model.*`. transformers would then look for audio/vision
towers that are not there. This script
  * renames every tensor `language_model.model.X` -> `model.X` (the names Gemma4ForCausalLM uses). The new names are
    shorter, so each safetensors header is rewritten in place and padded with spaces (allowed by the format);
  * replaces config.json with its text_config (model_type gemma4_text, architectures Gemma4ForCausalLM), keeping the
    eos ids and sampling defaults. The original is kept as config.multimodal.json.
Safe to run twice.
"""
import json, os, struct, sys

OLD, NEW = "language_model.model.", "model."


def rename_header(path):
    with open(path, "r+b") as f:
        (n,) = struct.unpack("<Q", f.read(8))
        header = json.loads(f.read(n))
        renamed = {(NEW + k[len(OLD):] if k.startswith(OLD) else k): v for k, v in header.items()}
        if renamed.keys() == header.keys():
            return 0
        blob = json.dumps(renamed, separators=(",", ":")).encode()
        if len(blob) > n:
            sys.exit(f"{path}: renamed header is longer than the original; cannot rewrite in place")
        f.seek(8)
        f.write(blob + b" " * (n - len(blob)))
        return sum(1 for k in header if k.startswith(OLD))


def main(folder):
    count = 0
    for name in sorted(os.listdir(folder)):
        if name.endswith(".safetensors"):
            count += rename_header(os.path.join(folder, name))
    index_path = os.path.join(folder, "model.safetensors.index.json")
    if os.path.exists(index_path):
        index = json.load(open(index_path))
        index["weight_map"] = {(NEW + k[len(OLD):] if k.startswith(OLD) else k): v for k, v in index["weight_map"].items()}
        json.dump(index, open(index_path, "w"), indent=2)

    cfg_path = os.path.join(folder, "config.json")
    cfg = json.load(open(cfg_path))
    if cfg.get("model_type") == "gemma4":
        json.dump(cfg, open(os.path.join(folder, "config.multimodal.json"), "w"), indent=2)
        text = dict(cfg["text_config"])
        text["architectures"] = ["Gemma4ForCausalLM"]
        text["model_type"] = "gemma4_text"
        for k in ("eos_token_id", "tie_word_embeddings", "transformers_version", "do_sample", "temperature", "top_k", "top_p"):
            if k in cfg:
                text.setdefault(k, cfg[k])
        text.pop("quantization", None)
        text.pop("quantization_config", None)
        json.dump(text, open(cfg_path, "w"), indent=2)
    print(f"renamed {count} tensors; config.json is now {json.load(open(cfg_path))['architectures']}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
