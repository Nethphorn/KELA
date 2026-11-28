#!/usr/bin/env python3
"""Merge one LoRA adapter from speech/finetune_qwen_asr.py into a normal Qwen3-ASR checkpoint, on the CPU.

    HF_HUB_OFFLINE=1 .venv-qwenasr/bin/python speech/merge_qwen_adapter.py models/qwen-asr-kela-v1/adapter-ep3 \
        --out models/qwen-asr-kela-v1/merged-ep3

The trainer merges on MPS at the end of a run, which can run out of GPU memory after hours of training; this does the
same merge on the CPU (slower, ~1 min, but never OOM on 16 GB). Never writes into an existing --out.
"""
import argparse, json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import qwen_khmer as q  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("adapter", type=Path)
ap.add_argument("--out", type=Path, required=True)
ap.add_argument("--base", default=q.DEFAULT_MODEL)
a = ap.parse_args()
if a.out.exists() and any(a.out.iterdir()):
    sys.exit(f"{a.out} exists and is not empty")

import torch
from peft import PeftModel

m = q.load(a.base, "cpu", dtype=torch.float32)
merged = PeftModel.from_pretrained(m.model, str(a.adapter)).merge_and_unload().to(torch.bfloat16)
merged.generation_config.temperature = None  # base config has temperature with do_sample=False: invalid on save
merged.save_pretrained(a.out, safe_serialization=True)
m.processor.save_pretrained(a.out)
(a.out / "KELA_FINETUNE.json").write_text(json.dumps({"base": a.base, "adapter": str(a.adapter)}, indent=1))
print(f"saved {a.out}  ->  QWEN_ASR_MODEL={a.out} npm run serve:qwen-asr")
