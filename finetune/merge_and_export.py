"""Merge the LoRA adapter into the base weights so the model can be served without PEFT.

    python merge_and_export.py --base-model google/gemma-4-E2B-it --adapter out/kela-lora/adapter --out out/kela-merged

Then serve it with any OpenAI-compatible server and point KELA at it:
    vLLM:    vllm serve out/kela-merged --port 8001
    Ollama:  convert to GGUF with llama.cpp (convert_hf_to_gguf.py), then `ollama create kela-gemma -f Modelfile`
    .env:    TUTOR_BACKEND=openai-compatible
             GEMMA_BASE_URL=http://127.0.0.1:8001/v1      (Ollama: http://127.0.0.1:11434/v1)
             GEMMA_MODEL=out/kela-merged                   (Ollama: kela-gemma)
"""
import argparse


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base-model", required=True)
    ap.add_argument("--adapter", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    import torch
    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer

    model = AutoModelForCausalLM.from_pretrained(args.base_model, torch_dtype=torch.bfloat16)
    merged = PeftModel.from_pretrained(model, args.adapter).merge_and_unload()
    merged.save_pretrained(args.out)
    AutoTokenizer.from_pretrained(args.adapter).save_pretrained(args.out)
    print(f"merged model saved to {args.out}")


if __name__ == "__main__":
    main()
