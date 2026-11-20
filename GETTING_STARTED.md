# KELA: getting started, start to finish

Everything below was run in a clean copy unless marked **(not run here)**. Commands assume you are in the project folder.

## 0. What you have

| Part | What it does | Needs |
|---|---|---|
| Web app + Express server | Lessons, grading, tutoring, voice | Node 20.6+ |
| Curriculum pipeline (Phase 1) | JSON curriculum, answer keys kept server-side, validation | Node |
| Tutor with retrieval (Phase 2) | Finds the right lesson card, builds the Gemma prompt | Node (+ a Gemma server for real model replies) |
| Fine-tuning (Phase 3) | LoRA dataset, training, evaluation | Python + a GPU **(not run here)** |
| Talk with KELA (Phase 4) | Speech in, speech out, Gemini fallback, event log | Node (+ speech models optional) |
| Recommendation model (Phase 5) | Practice / progressing / ready | Python + scikit-learn |
| System evaluation (Phase 6) | Report on correctness, latency, etc. | Node |

## 1. Install and run the app (about 3 minutes)

```bash
npm install
cp .env.example .env          # then edit .env
npm start                     # http://localhost:8000
```

* With **no keys at all** the lessons, grading, curated hints and explanations, and recommendations work.
  Voice features and model-written tutoring need either a Gemini key or your own models (steps 4-6).
* Put your Gemini key in `.env` as `GEMINI_API_KEY=...` (rotate any key that was ever committed or shared).
* Open the app, pick a lesson, answer a question. Use the **Hint** button for a guiding hint. Each browser gets a random
  student id (stored in the browser only) so activity can be logged.

## 2. Check everything is healthy

```bash
npm test                      # 68+ Node tests (curriculum, tutor, server, voice, recommender)
npm run test:py               # Python scoring tests
npm run curriculum:check      # rebuilds curriculum, validates 1500+ checks
npm run rag:eval              # retrieval hit rate
```

## 3. Edit the curriculum

Source of truth: `data/lesson_N.json` plus `curriculum/authoring/*.json`. After editing:

```bash
npm run curriculum:build && npm run curriculum:validate
```

Mark an explanation as human-checked with `explanation_km_status: "reviewed"` and it will never be overwritten.
Correct answers live only in `curriculum/answer_keys/` and are never sent to the browser. Lessons 2 and 3 are placeholders
until you add the real questions.

## 4. Use a Gemma model for tutoring (Phase 2/3)

Pick one in `.env`:

```bash
# Gemma through the Gemini API
TUTOR_BACKEND=gemini-api
GEMMA_MODEL=<hosted gemma model id>

# or your own server (Ollama / vLLM / llama.cpp), e.g. the fine-tuned model
TUTOR_BACKEND=openai-compatible
GEMMA_BASE_URL=http://127.0.0.1:11434/v1
GEMMA_MODEL=kela-gemma
```

**Running your own merged fine-tuned model with no Gemini at all: follow [docs/LOCAL_GEMMA.md](docs/LOCAL_GEMMA.md)** (`npm run check:merged`, `npm run serve:gemma`, `npm run check:model`).

Restart, then `curl -s localhost:8000/api/tutor -H 'content-type: application/json' -d '{"mode":"chat","message":"How do I round 4 870?"}'`.
If the model is down or leaks the answer, the server falls back to a curated reply (`guard` field says why).

## 5. Fine-tune Gemma with LoRA (Phase 3) **(not run here: needs a GPU)**

```bash
npm run finetune:data                       # builds finetune/data/*.jsonl (train/val/test, held-out questions)
cd finetune && pip install -r requirements.txt
python train_lora.py --dry-run              # validates the data, no GPU needed
python train_lora.py --base-model <small instruction-tuned Gemma> --out out/kela-lora
python evaluate.py --base-model <same> --adapter out/kela-lora/adapter   # base vs fine-tuned on unseen questions
```

Confirm the base model id in `finetune/README.md` is available to you before starting. Serve the merged model with
Ollama/vLLM and point `GEMMA_BASE_URL` at it (step 4).

## 6. Talk with KELA using your own speech models (Phase 4)

Pipeline: child speaks -> STT -> backend -> curriculum retrieval -> Gemma -> TTS -> KELA speaks.

1. Choose models using [docs/SPEECH_MODELS.md](docs/SPEECH_MODELS.md) (check licences; none were benchmarked here).
2. Run a local speech server **(not run here)**:
   `pip install torch transformers soundfile numpy` then
   `STT_MODEL_ID=<khmer whisper checkpoint> TTS_MODEL_ID=facebook/mms-tts-khm python speech/local_speech_server.py --port 8100`
   (or any server that speaks the OpenAI `/audio/transcriptions` and `/audio/speech` API).
3. In `.env`:
   ```bash
   TALK_PIPELINE=modular
   STT_PROVIDERS=local,gemini      # drop ",gemini" to test only your own model
   TTS_PROVIDERS=local,gemini
   STT_BASE_URL=http://127.0.0.1:8100/v1
   TTS_BASE_URL=http://127.0.0.1:8100/v1
   ```
4. Restart and use the microphone buttons. Each response includes `providers.stt`, `fallback_used` and per-stage `timings`.

Without `TALK_PIPELINE`, `/api/talk` keeps the original single-call Gemini behaviour.

## 7. Where learning data goes

`var/events.jsonl` (one JSON event per line): `answer`, `hint`, `tutor_turn`, `voice_turn`.
Pseudonymous student ids only. No audio. No transcripts unless `STORE_TRANSCRIPTS=1`.
Delete one child's data: `curl -X DELETE localhost:8000/api/students/<id>`. Back this file up; it is your training data for step 9.
Get parental/school consent before collecting data from real children. To use MongoDB/Postgres later, replace `lib/store.js`
(keep its four methods).

## 8. Try the recommendation endpoint

```bash
curl 'localhost:8000/api/recommendation?studentId=<id from the browser>'
```

It needs 3+ answers on a topic and returns `insufficient_data` before that. The response includes `model.warning` while the shipped model is the simulated demo.

## 9. Train the recommender on real student data (Phase 5)

Your 51 questions are content, not student data. You need logged activity from real learners, and an outcome for each
(here: accuracy on their next 5 answers on that topic). Aim for at least 100 students and a few weeks of use before trusting it.

```bash
node scripts/build-recommender-dataset.mjs var/events.jsonl ml/data/real.csv
python3 ml/train_recommender.py --data ml/data/real.csv --out models/recommender.json --report ml/data/eval_results.json
npm test          # parity test: JS predictions must equal scikit-learn's
```

Look at `ml/data/eval_results.json`: the model must beat `baseline_rule_last3` on held-out **students**. If it does not,
use the simple rule instead. Rerun when `lib/features.js` changes (the server refuses a model whose features do not match).
To regenerate the *demo* model: `npm run sim:students && npm run reco:dataset && python3 ml/train_recommender.py --data ml/data/dataset.csv --out models/recommender.json --synthetic`.

## 10. Evaluate the whole system (Phase 6)

```bash
npm run eval:system        # eval/REPORT.md: math, curriculum, Khmer proxies, tutoring safety, recommender
npm run eval:latency       # eval/latency.json (add --use-env to include your models)
npm run eval:sheets        # blank teacher rating sheets in eval/rubrics/
npm run eval:ratings       # summarise filled sheets
npm run eval:asr -- eval/asr/manifest.csv --providers local,gemini   # needs real recordings
```

Read the "Not measured" list at the bottom of `eval/REPORT.md` before reporting results to anyone.

## 11. Troubleshooting

| Symptom | Fix |
|---|---|
| `npm start` says .env not found | `cp .env.example .env` |
| Voice says "Set GEMINI_API_KEY" | Add the key, or configure `STT_PROVIDERS`/`TTS_PROVIDERS` with a local server |
| Tutor replies are always the same curated text | `TUTOR_BACKEND` not set, or the model is unreachable (look for `guard` in the response) |
| `/api/recommendation` returns `insufficient_data` | The child needs 3+ answers on that topic |
| Server refuses to start: recommender features mismatch | Retrain the model (step 9) |
| `var/events.jsonl` growing | Expected; rotate/back up, or set `EVENTS_FILE=off` |
