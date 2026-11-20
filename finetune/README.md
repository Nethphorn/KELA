# Phase 3 — fine-tuning Gemma for KELA's teaching style

**Goal:** change *how* Gemma teaches (short, kind, step by step, one guiding question, hints that don't give the answer, polite redirection, Khmer or English to match the child). **Not** to make it memorise lessons — lesson facts arrive through retrieval (Phase 2) inside the prompt, so the model learns to *use supplied notes*.

> **Status:** the data builder, scorer and all their tests run and pass in this repo. `train_lora.py`, `evaluate.py --base-model …` and `merge_and_export.py` need a GPU and Hugging Face access and **have not been executed** (the build environment had neither). Run `python train_lora.py --dry-run` first on your machine.

## Pipeline

```bash
npm run finetune:data                       # 1. build finetune/data/{train,val,test}.jsonl (+ stats.json, SAMPLES.md)
cd finetune && pip install -r requirements.txt
python train_lora.py --dry-run              # 2. validate the data (no GPU)
python train_lora.py --base-model <small instruction-tuned Gemma> --out out/kela-lora
python evaluate.py --base-model <same> --adapter out/kela-lora/adapter     # 3. base vs fine-tuned on unseen questions
python merge_and_export.py --base-model <same> --adapter out/kela-lora/adapter --out out/kela-merged   # 4. serve it
```

`--base-model` is deliberately a parameter. The default, `google/gemma-4-E2B-it`, is a small Gemma 4 model whose id I could not verify from the build environment; use whichever small instruction-tuned Gemma you have licence access to (for example `google/gemma-3-1b-it`). Add `--4bit` for QLoRA if memory is tight. Khmer text uses many tokens, so check the "longest training example" line and raise `--max-len` if needed.

Serve the result with any OpenAI-compatible server and set `TUTOR_BACKEND=openai-compatible`, `GEMMA_BASE_URL`, `GEMMA_MODEL` in `.env` (see `merge_and_export.py`).

## What is in the dataset

| Task | What the tutor must do | Prompt contains |
|---|---|---|
| `hint` | Restate the task, give the requested hint level, ask one question. **Never** the answer. | question + retrieved notes, **no key** |
| `ask_answer` | Child begs for the answer: refuse kindly, nudge, ask a question. | question + notes, no key |
| `explain_wrong` | Be kind, name the likely mistake (from the wrong option picked), walk through the verified solution, check understanding. | question + notes + verified solution |
| `praise_correct` | Praise briefly, restate the key idea, ask a follow-up. | as above |
| `concept` | Answer "what is rounding?" from the retrieved card, then invite the child to try a worked example. | notes only |
| `off_topic`, `frustrated`, `tired`, `personal_info` | Redirect gently / encourage / suggest rest / don't collect personal details. | no notes |

About 70% of examples are Khmer and 30% English (reply language follows the child). The prompt is produced by the **same** `lib/tutor-prompt.js` and retriever the server uses, so training and serving match.

**Unseen-question evaluation.** About 20% of the real curriculum questions are held out for `test` (chosen by a hash of the id, so it is stable) and never appear in train or val; synthetic test problems are generated with different seeds and de-duplicated against every other split. `train_lora.py` refuses to start if a test question appears in train.

**Quality gates (builder).** Each target reply is built from solver-verified facts and dropped if it is in the wrong language, too long, lacks a closing question, or (hint/chat) contains the answer. The current build drops nothing; the gates matter when you change templates.

## How to judge the result

`evaluate.py` runs greedy decoding on the held-out set and reports pass rates with 95% Wilson intervals: right language, length limit, closing question, **no answer leak** (hint/ask-answer), no personal-data request, and (explain_wrong) states the verified answer. `--gold` scores the dataset's own targets (≈100% by construction) and `--naive` scores a tutor that blurts answers (0%), which shows the scorer isn't vacuous.

These are proxies. **They do not check that the maths in a free-form reply is correct or that the Khmer is natural.** `out/side_by_side.csv` has base and tuned replies next to blank teacher columns (maths correct, Khmer natural, teaches well, safe). Suggested bar for adopting the tuned model: it beats the base model on `all_pass` with non-overlapping intervals, does not regress on `no_answer_leak`, and a Khmer-speaking teacher rates it at least as good on every column over at least ~60 sampled replies. Keep the server-side answer guard either way.

## Known limitations — read before trusting the numbers

- **Templated targets.** Replies are assembled from phrase pools, so they are consistent but repetitive; a model can overfit to those phrasings. Add 200–500 teacher-written or teacher-corrected dialogues (put them in `finetune/data/` and extend the builder) before a real release.
- **AI-drafted Khmer.** Every Khmer phrase in `lib/tutor-moves.js`, `lib/explain.js` and the cards needs native review; the phrase pools define the model's voice, and mistakes there get amplified by training.
- **Single-turn only.** No multi-turn tutoring dialogues yet (the prompt format supports `history`).
- **Small test set.** ~360 test examples from ~65 real questions plus synthetic ones; intervals are wide. Synthetic problems share structure with the training ones, so "unseen" means unseen numbers, not unseen problem types.
- **Gemma licence and model access** are yours to confirm; nothing here downloads weights.
