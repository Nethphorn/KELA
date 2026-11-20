#!/usr/bin/env python3
"""LoRA fine-tune Gemma 4 E2B (4-bit, MLX) on KELA's tutoring data, on an Apple-silicon Mac.

    ../.venv-mlx/bin/python train_mlx.py                       # data/improved -> ../models/kela-gemma4-lora
    ../.venv-mlx/bin/python train_mlx.py --data data/improved --iters 1000

Why a wrapper around `mlx_lm lora`: Gemma 4's chat template switches "thinking" on unless told otherwise, and
mlx-lm renders training chats with the tokenizer's default. KELA serves with thinking OFF, so training must render
the same way or the model learns a prompt format it never sees. Everything else is mlx-lm's own trainer: loss on the
assistant reply only (--mask-prompt), validation loss every --steps-per-eval, adapter saved to --adapter-path.

Serve:  ../.venv-mlx/bin/python -m mlx_lm server --model mlx-community/gemma-4-e2b-it-4bit \\
            --adapter-path ../models/kela-gemma4-lora --port 8200 --chat-template-args '{"enable_thinking": false}'
"""
import sys

from mlx_lm import lora
from mlx_lm.tokenizer_utils import TokenizerWrapper

_apply = TokenizerWrapper.apply_chat_template


def _no_thinking(self, *args, **kwargs):
    kwargs.setdefault("enable_thinking", False)
    return _apply(self, *args, **kwargs)


TokenizerWrapper.apply_chat_template = _no_thinking

DEFAULTS = {
    "--model": "mlx-community/gemma-4-e2b-it-4bit",
    "--data": "data/improved",
    "--adapter-path": "../models/kela-gemma4-lora",
    "--iters": "3600",           # ~2 epochs of ~1.9k examples (iters count micro-batches)
    "--batch-size": "1",         # Gemma 4's 262k vocab makes logits huge; batch 4 swapped a 16 GB Mac to a crawl
    "--grad-accumulation-steps": "4",  # effective batch 4
    "--learning-rate": "1e-4",
    "--num-layers": "16",        # LoRA on the top 16 of 35 layers
    "--max-seq-length": "1024",  # longest training example is ~950 tokens
    "--steps-per-eval": "400",
    "--val-batches": "60",
    "--save-every": "400",
}

if __name__ == "__main__":
    args = sys.argv[1:]
    for flag, value in DEFAULTS.items():
        if flag not in args:
            args += [flag, value]
    sys.argv = ["mlx_lm.lora", "--train", "--fine-tune-type", "lora", "--mask-prompt", "--grad-checkpoint", *args]
    lora.main()
