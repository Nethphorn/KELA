# KELA's tutor model: fine-tuned Gemma 4, with Gemini as a backup

Hints, "why was I wrong" explanations, praise and chat come from **Gemma 4 E2B** (`mlx-community/gemma-4-e2b-it-4bit`),
fine-tuned for KELA with a LoRA adapter and running locally on an Apple-silicon Mac with MLX. Every prompt is built from
the lesson notes, the question and the solver-verified answer (RAG), so the model explains facts it was given; it does
not have to know them.

## How a reply is chosen

```
Gemma 4 + KELA adapter ──passes checks──▶ child
        │ fails / down
        ▼
Gemini (same RAG prompt, optional) ──passes checks──▶ child
        │ fails / off
        ▼
curated curriculum text ──▶ child
```

The checks (`lib/reply-check.js` + the answer guard in `lib/tutor.js`) reject: an empty reply, a reply that gives away
the answer before the child has tried, letters from another script (Lao, Thai, …), a stuck repeat, the wrong language,
and any number of 2+ digits that is not in the lesson notes, question or solution. The `guard` field in the API
response says which check a fallback was for. Training data passes through the same checks (`finetune/common.py`), so
what the model is trained toward and what the app lets through agree.

Gemma answers first every time; Gemini only sees prompts Gemma got wrong. Gemini never sees anything a child said or
recorded beyond what the tutor prompt already contains.

## Run it

```bash
# once
uv venv .venv-mlx --python 3.12 && uv pip install --python .venv-mlx/bin/python mlx-lm==0.32.2

npm run serve:gemma        # port 8200, Gemma 4 + models/kela-gemma4-lora, thinking off
npm start                  # port 8000
```

`.env`:

```bash
TUTOR_BACKEND=openai-compatible
GEMMA_BASE_URL=http://127.0.0.1:8200/v1
GEMMA_MODEL=default_model          # mlx_lm server's name for the model it was started with
TUTOR_FALLBACK=gemini              # remove to run Gemma-only (curated text is still the last resort)
TUTOR_FALLBACK_MODEL=gemini-2.5-flash
GEMINI_API_KEY=...                 # must be valid; and delete GEMINI_DISABLED=1, which blocks all Gemini calls
```

The first log line shows the chain, e.g. `Tutor: openai-compatible:default_model > gemini-api:gemini-2.5-flash > curated`.

**Thinking must stay off.** Gemma 4's chat template turns "thinking" on by default, and the model then writes its
reasoning instead of a reply. `serve:gemma` passes `--chat-template-args '{"enable_thinking": false}'`; training and
evaluation render prompts the same way.

## Retrain it

```bash
npm run finetune:improve   # rewrite the templated training replies (~2.5 h on an M2)
npm run finetune:train     # LoRA, 3600 steps at batch 1 -> models/kela-gemma4-lora (~8 h on a 16 GB M2;
                           # a checkpoint NNNNNNN_adapters.safetensors is saved every 400 steps)
npm run finetune:eval -- --adapter ../models/kela-gemma4-lora   # held-out test set
npm run finetune:eval                                           # base model, for comparison
```

`finetune:improve` is self-distillation by rejection sampling: Gemma writes 3-4 replies per training prompt, and the best
reply that passes every check replaces the robotic template. Prompts with no passing reply keep the verified template.
With a working Gemini key, `cd finetune && ../.venv-mlx/bin/python improve_targets.py --teacher gemini` uses Gemini as
the teacher instead (same checks). Only curriculum prompts are sent. `test.jsonl` is never rewritten.

The automatic checks cannot tell natural Khmer from awkward Khmer. `finetune/out/eval_*.json` holds every reply; have a
Khmer-speaking teacher read a sample (`eval/rubrics/tutoring_rubric.csv`) before trusting a new adapter.

## Check the running app really uses it

```bash
node --env-file=.env scripts/check-tutor-model.mjs
```

Prints each reply with its source and flags (`NOT FROM MODEL (reason)`, `LEAKS ANSWER`, `WRONG LANGUAGE`, `TOO LONG`).

## Legacy: Gemma 3 1B

The earlier model (`models/kela-gemma-16bit/`, `npm run serve:gemma3-legacy`) is kept for comparison. On 24 Khmer test
prompts it passed every check on 1, and wrote Lao/Thai letters into Khmer replies; Gemma 4 E2B without any fine-tuning
passed 11 and never mixed scripts.
