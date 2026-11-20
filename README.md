# KELA — Daily Learning Assistant

KELA is a curriculum-based learning web app with a Khmer/English lesson player, randomized multiple-choice practice, server-side answer checking, speech input, and generated speech and explanations.

The frontend is plain HTML, CSS, and JavaScript; Express serves the app, lesson APIs, and Gemini-backed voice features. Lesson content is authored in JSON files under `data/` and built into a validated curriculum under `curriculum/` (public questions, backend-only answer keys, and retrieval cards). An optional retrieval-augmented Gemma tutor and a LoRA fine-tuning pipeline sit on top.

## Features

- Dashboard with course cards and lesson progress.
- Curriculum content and question pools loaded from the backend.
- Mixed practice and topic-based lesson sessions with randomized questions and shuffled choices.
- Server-side deterministic answer checking against the curriculum answer key.
- Correct answers show the verified curriculum explanation. Incorrect answers can request a short, child-friendly explanation in Khmer from Gemini.
- Text-to-speech (TTS) for a question or the current feedback.
- Speech-to-text (ASR) that transcribes a spoken response and matches it to one of the displayed options.
- "Talk with KELA" on the course learning page for an open-ended voice conversation with a child-focused math tutor. It records up to 10 seconds and uses one low-latency Gemini request to understand the audio and create a short response, then reads KELA's Khmer response aloud.
- Session score, pass/fail result, XP, coins, and best lesson scores. These progress values are currently stored in the browser's `localStorage`, not in a student account or server database.
- Every question has a learning objective, a difficulty level (1–3) and Khmer + English step-by-step explanations; correct answers show the Khmer explanation.
- Answer keys, explanations and steps stay on the server; public responses contain question text only. Only the three front-end files are served.
- `POST /api/tutor`: retrieval-augmented Gemma tutor (hints that never reveal the answer, mistake explanations, concept chat) with a curriculum-only fallback when no model is configured.
- Curriculum validator, retrieval evaluation, and a Khmer/English LoRA fine-tuning pipeline (`finetune/`).

## Requirements and setup

- Node.js 20.6 or newer
- A Gemini API key for generated explanations, TTS, and speech recognition

```bash
npm install
cp .env.example .env
```

Set `GEMINI_API_KEY` in `.env`, then start the server:

```bash
npm start
```

Useful commands:

| Command | What it does |
|---|---|
| `npm test` | 52 tests: solver, validator (with deliberate breakages), tutor safety, server exposure |
| `npm run curriculum:build` | Rebuild `curriculum/` from `data/` (keeps human-reviewed Khmer) |
| `npm run curriculum:validate` | Validate and write `curriculum/VALIDATION_REPORT.md` |
| `npm run curriculum:check` | CI check: build is up to date and validation passes |
| `npm run rag:eval` | Score retrieval on the gold query set |
| `npm run finetune:data` | Regenerate the fine-tuning dataset |
| `npm run test:py` | Python dataset and scorer tests |

Open <http://localhost:8000>. Do not use VS Code Live Server or `file://`; API calls must go to the Express server. The server listens on `127.0.0.1` and defaults to port `8000`.

## Configuration

| Environment variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | None | Required for Gemini features. Keep the key in `.env`; do not put it in browser code or commit it. |
| `GEMINI_TTS_MODEL` | `gemini-3.1-flash-tts-preview` | Gemini model used to generate speech audio. |
| `GEMINI_TTS_VOICE` | `Kore` | Gemini prebuilt voice name for TTS. |
| `GEMINI_ASR_MODEL` | `gemini-3.8-flash` | Gemini Interactions model used for audio transcription and answer-option matching. |
| `GEMINI_EXPLANATION_MODEL` | `gemini-2.5-flash` | Gemini model used to explain incorrect answers in Khmer. |
| `GEMINI_TUTOR_MODEL` | `gemini-2.5-flash-lite` | Lightweight Gemini multimodal model used to understand Talk audio and generate short tutor replies in one request. A `GEMINI_TUTOR_MODEL` value in `.env` overrides this default. |
| `PORT` | `8000` | Local HTTP server port. |
| `TUTOR_BACKEND` | auto | How `POST /api/tutor` reaches Gemma: `gemini-api`, `openai-compatible` (Ollama, vLLM, llama.cpp; use this for your fine-tuned model) or `none` (curated curriculum text only). Auto-detects from the variables below. |
| `GEMMA_MODEL` | None | Model id for the tutor backend. |
| `GEMMA_BASE_URL` | None | Base URL of an OpenAI-compatible server, e.g. `http://127.0.0.1:11434/v1`. |
| `GEMMA_API_KEY` | None | Optional bearer token for that server. |
| `TUTOR_MAX_TOKENS` / `TUTOR_TEMPERATURE` | `200` / `0.4` | Reply length cap and sampling temperature. |

Gemini model availability and API access depend on the Google AI account and API configuration.

## Curriculum data

| Owner | Course ID | File |
|---|---:|---|
| Tito | 1 | `data/lesson_1.json` |
| Prathna | 2 | `data/lesson_2.json` |
| Houykea | 3 | `data/lesson_3.json` |

Example source question (`data/lesson_N.json`). The build splits it: the public copy in `curriculum/content/` drops `answer` and `explanation_en` and gains `lesson_id`, `objective_ids`, `difficulty`; the key, `explanation_km`, steps and per-wrong-option misconceptions go to `curriculum/answer_keys/`.

```json
{
  "id": "1-06",
  "type": "choice",
  "topic": "place_value",
  "prompt_km": "Question text in Khmer",
  "prompt_en": "Question text in English",
  "visual": "77 896",
  "options": ["70", "70 000", "7 000", "700"],
  "answer": 1,
  "explanation_en": "The ten-thousands digit has a value of 70 000.",
  "tts_text": "Khmer text to read aloud"
}
```

`answer` is a zero-based index into `options`. The files in `data/` are the **authoring sources**; the server loads the built curriculum in `curriculum/` (see [Curriculum pipeline](#curriculum-pipeline-phase-1)). The browser receives public question fields only: never `answer`, explanations, steps or misconceptions.

## HTTP API

All routes below are served by the same-origin Express server. JSON endpoints use `Content-Type: application/json`, except `POST /api/transcribe` and `POST /api/talk`, which use `multipart/form-data`.

### `GET /api/courses/:id`

Returns course metadata and public versions of its questions, suitable for the lesson player. For example:

```bash
curl http://localhost:8000/api/courses/1
```

Question entries omit the answer key and `explanation_en`. Returns `404` if the course ID is unknown.

### `GET /api/lessons/:id`

Retrieves one public question by question ID:

```bash
curl http://localhost:8000/api/lessons/1-06
```

The response includes the question prompt and options but not the answer key or English explanation. Returns `404` if the question ID is unknown.

### `POST /api/lessons/:id/answer`

Checks the submitted option deterministically on the server. `selectedAnswer` can be a zero-based option index or an A–D letter. The frontend sends the original option index, so its shuffled display order does not affect scoring.

```bash
curl -X POST http://localhost:8000/api/lessons/1-06/answer \
  -H 'Content-Type: application/json' \
  -d '{"selectedAnswer":"B"}'
```

Example correct response:

```json
{
  "correct": true,
  "feedback": "Correct! Well done!",
  "explanation": "In 77 896, look at the ten-thousands place. The digit in the ten-thousands place is 7. 7 in the ten-thousands place is worth 70 000.",
  "explanation_km": "ក្នុងចំនួន 77 896 សូមមើលខ្ទង់ម៉ឺន។ លេខនៅខ្ទង់ម៉ឺនគឺ 7។ លេខ 7 នៅខ្ទង់ម៉ឺនមានតម្លៃ 70 000។"
}
```

Incorrect answers return `correct: false`, friendly feedback, and `null` for `explanation` and `explanation_km`. Invalid selections return `400`; an unknown question returns `404`. This endpoint does not call Gemini.

### `POST /api/lessons/:id/explanation`

Requests a short Khmer explanation for an incorrect answer. The server verifies that the submitted option is wrong, then sends the question, topic, selected option, verified answer, and curriculum explanation to Gemini. Correct selections are rejected with `400`.

```bash
curl -X POST http://localhost:8000/api/lessons/1-06/explanation \
  -H 'Content-Type: application/json' \
  -d '{"selectedAnswer":0}'
```

Example response:

```json
{
  "explanation": "A Khmer explanation generated for the learner."
}
```

Requires `GEMINI_API_KEY`. Gemini errors are returned as API errors rather than silently treated as successful explanations.

### `POST /api/tutor`

Retrieval-augmented tutor (Phase 2). The server finds the relevant lesson cards, builds the prompt, calls Gemma, and screens the reply.

```bash
curl -X POST http://localhost:8000/api/tutor -H 'Content-Type: application/json' \
  -d '{"mode":"hint","questionId":"1-30","hintLevel":2}'
```

| Field | Notes |
|---|---|
| `mode` | `chat` (free question), `hint` (stuck on `questionId`), `explain_wrong` or `praise_correct` (also send `selectedAnswer`; must match whether the pick is wrong/right) |
| `message` | What the child said, up to 500 characters (required for `chat`) |
| `questionId` | Quiz question on screen; required for the other modes |
| `hintLevel` | 1–3, default 1 |
| `history` | Up to 8 `{role: "user"\|"assistant", content}` turns |
| `lang` | `km` or `en`; detected from `message` when omitted |

Response: `{ reply, mode, lang, source: "model"\|"curriculum", cards: [...], guard? }`. With no model configured, or if it fails, `source` is `curriculum` and the reply is the curated Khmer/English text. `guard` explains why the model text was replaced (`answer_leak_blocked`, `model_unavailable`, `empty_reply`). In `hint` and `chat` modes the model is **never sent the answer key**, and a reply that states the correct answer is replaced before it leaves the server.

### `POST /api/tts`

Generates audio for the supplied text using Gemini TTS. Text must contain 1–2,000 characters.

```bash
curl -X POST http://localhost:8000/api/tts \
  -H 'Content-Type: application/json' \
  -d '{"text":"Text to read aloud"}' \
  --output speech.audio
```

Returns audio bytes (Gemini PCM output is wrapped as WAV). Check the response content type to determine the returned audio format. Invalid text returns `400`; Gemini failures are reported as errors.

### `POST /api/transcribe`

Accepts a recorded audio file and a JSON-encoded list of answer options as multipart form fields:

```bash
curl -X POST http://localhost:8000/api/transcribe \
  -F 'audio=@answer.webm;type=audio/webm' \
  -F 'options=["70","70 000","7 000","700"]'
```

Example response:

```json
{
  "transcript": "70 000",
  "optionIndex": 1
}
```

`optionIndex` is zero-based and is `null` if the model cannot confidently match the audio. The API accepts 2–8 string options and audio uploads up to 15 MB. The browser then submits the matched option through the normal answer-check endpoint. The ASR request uses `store: false`; audio is processed for the request and is not saved by this app.

### `POST /api/talk`

Transcribes an open-ended spoken message and generates the next reply in a friendly math-tutor conversation. Send multipart fields `audio` (an audio file), `history` (JSON array of up to 8 `{ "role": "user" | "model", "text": "..." }` messages; the frontend sends at most 4), and optional `courseTitle`.

```bash
curl -X POST http://localhost:8000/api/talk \
  -F 'audio=@question.webm;type=audio/webm' \
  -F 'history=[]' \
  -F 'courseTitle=Numbers up to 100,000'
```

Example response:

```json
{
  "transcript": "Why is the first seven worth more?",
  "reply": "Simple Khmer tutor response."
}
```

The endpoint uses `GEMINI_TUTOR_MODEL` for a single multimodal request that understands the audio, returns a transcript, and generates a short Khmer tutor response. This avoids a separate speech-recognition model call for each Talk turn. A model-family-appropriate minimum thinking setting, short output, 10-second recording cap, and short conversation history are configured to reduce response time. The browser then calls `POST /api/tts` to speak the response. Recordings are limited to 15 MB on the server. Audio is sent to Gemini for processing and is not saved by this app. The browser keeps up to 4 recent conversation messages in memory for follow-up turns; the conversation is cleared when another course is opened or the page is reloaded.

Response time depends on microphone upload speed, network conditions, Gemini service load, and TTS generation. These changes aim to make responses faster but cannot guarantee a response within five seconds. The text response appears before TTS playback finishes.

If Talk reports a connection error, make sure the KELA server has internet access and can reach `generativelanguage.googleapis.com`, then retry. Gemini requests time out after 30 seconds; the server returns a specific network or timeout error instead of the raw `fetch failed` message.

### Static and protected paths

- Only `/`, `/index.html`, `/app.js` and `/styles.css` are served. Everything else (`server.js`, `package.json`, `README.md`, `copy/`, `data/`, `curriculum/`, `lib/`, `finetune/`, `node_modules/`) returns `404`. Earlier versions served the whole project folder, which exposed the server source and `copy/server.js`; `tests/server.test.mjs` now guards against that.

## How Gemini is used

KELA uses hosted Gemini inference for speech and explanations. It does **not** train or fine-tune a model on the lesson JSON.

| Capability | Model / API | What KELA sends and receives |
|---|---|---|
| Answer checking | No model | The server compares the submitted option index with the answer index in the curriculum JSON. |
| Incorrect-answer explanation | `GEMINI_EXPLANATION_MODEL` using Gemini `generateContent` | The server sends the question context and verified answer; Gemini returns a brief Khmer explanation. |
| Tutor hints / chat (`POST /api/tutor`) | Gemma via `TUTOR_BACKEND` (Gemini API or your own OpenAI-compatible server), or no model | Retrieved lesson cards + the question (never the key in hint/chat); optional fine-tuned LoRA model. |
| Text-to-speech | `GEMINI_TTS_MODEL` using Gemini `generateContent` with audio response modality | The server sends text and voice configuration; Gemini returns audio, which the server sends to the browser. |
| Speech recognition and option matching | `GEMINI_ASR_MODEL` using the Google GenAI Interactions API | The server sends audio and the displayed options; Gemini returns a transcript and option index (or `null`). |
| Talk with KELA | `GEMINI_TUTOR_MODEL`, then `GEMINI_TTS_MODEL` | One multimodal Gemini request understands the child's recording and generates a short Khmer tutor reply with transcript; the browser then calls TTS to speak that reply. |

The flow for a wrong answer is: deterministic server check → separate Gemini explanation request → display explanation → optional TTS request to read it aloud. Talk combines audio understanding and tutor response into one Gemini request, followed by TTS playback. A Gemini explanation failure does not change whether the answer was marked correct or incorrect.

## Curriculum pipeline (Phase 1)

```
data/lesson_N.json          authoring source (what Tito / Prathna / Houykea edit)
curriculum/authoring/       lesson_meta.json (objectives, overrides) · concepts.authored.json (RAG cards)
        │  npm run curriculum:build        (scripts/build-curriculum.mjs, safe to re-run)
        ▼
curriculum/content/         PUBLIC: questions + objectives + difficulty (sent to the browser)
curriculum/answer_keys/     BACKEND ONLY: answer, English + Khmer explanation, steps, per-wrong-option misconceptions
curriculum/knowledge/       concepts.json: bilingual lesson cards with 3-level hints, worked examples
curriculum/schema/          JSON Schemas (usable as MongoDB `$jsonSchema` validators if you move to MongoDB later)
        │  npm run curriculum:validate     (writes curriculum/VALIDATION_REPORT.md)
```

JSON files were kept rather than MongoDB: the whole bank is a few hundred KB, the server already loads it at startup, and the document shapes map one-to-one onto Mongo collections if you need an editor UI or student data later.

**What the validator proves.** `lib/solver.js` re-derives every answer from the question *text* (never from the key) and compares it with the key; it checks that exactly one option is correct, that options are distinct after normalising spacing and Khmer digits, that Khmer number words in `visual` agree with the English words, that English and Khmer prompts contain the same numbers, that explanations state the answer, that public files contain no answer fields, that objectives/topics line up, and that worked examples in the knowledge cards do not reuse a real question. `tests/curriculum.test.mjs` deliberately breaks each of these and checks the validator notices.

**What it cannot prove.** That the Khmer is natural, that wording matches the textbook (`1-14`, `1-15` are still flagged `verify_against_book`), or that the difficulty levels are right (they follow a documented structural rubric, `rubric-v1`, until you have student response data).

**Editing a Khmer explanation.** Change `explanation_km` in `curriculum/answer_keys/lesson_N.json` and set `"explanation_km_status": "reviewed"`; the build will never overwrite it.

## Tutor with retrieval (Phase 2)

`lib/retriever.js` ranks knowledge cards by (1) the on-screen question's topic, (2) the misconception code of the wrong option picked, (3) structural signals such as a rounding that carries or a 0 digit, (4) keywords in the child's own Khmer/English words. `lib/tutor-prompt.js` puts the winning cards in the prompt; `lib/tutor.js` calls the model and screens the reply. A card that happens to contain the answer to the question on screen is withheld in hint/chat mode (`leaks_for`).

Measure it with `npm run rag:eval` (gold queries in `tests/fixtures/retrieval_queries.json`).

### When to add a vector database

Add embeddings when **real** logged child queries show hit@2 below roughly 85% on `npm run rag:eval`, or the corpus passes a few hundred cards, or you start retrieving from free-text sources (scanned textbook pages, teacher notes). The two paraphrase failures already in the gold set ("the thing where you look next door and go up or down") are the kind of query that would motivate it. Until then a vector index would add a service to run and a ranking you cannot explain to a teacher.

## Fine-tuning Gemma (Phase 3)

See [`finetune/README.md`](finetune/README.md). `npm run finetune:data` builds ~2,500 Khmer/English tutoring examples (teaching style, not curriculum facts); `finetune/train_lora.py` trains a LoRA adapter; `finetune/evaluate.py` compares the original and fine-tuned model on questions neither has seen. Training needs a GPU and has not been run in this repository's build environment.

## Voice, learning data, recommendations and evaluation (Phases 4-6)

Full start-to-finish instructions are in **[GETTING_STARTED.md](GETTING_STARTED.md)**. Summary:

* **Talk with KELA (Phase 4).** `TALK_PIPELINE=modular` makes `/api/talk` run *speech-to-text -> curriculum retrieval -> Gemma -> reply* (the browser then calls `/api/tts`). STT and TTS are provider chains (`STT_PROVIDERS=local,gemini`), so your own models are tried first and Gemini is the optional fallback. Model candidates and the evaluation procedure: [docs/SPEECH_MODELS.md](docs/SPEECH_MODELS.md).
* **Own Gemma, no Gemini.** `serve/gemma_server.py` serves your merged fine-tuned model (OpenAI-compatible); `GEMINI_DISABLED=1` guarantees no Gemini calls. Setup and caveats: [docs/LOCAL_GEMMA.md](docs/LOCAL_GEMMA.md).
* **Learning events.** Answers, hints, tutor turns and voice turns are appended to `var/events.jsonl` under a random pseudonymous student id. Audio is never stored; transcripts only with `STORE_TRANSCRIPTS=1`. `DELETE /api/students/:id` erases a child's data.
* **Recommendations (Phase 5).** `GET /api/recommendation?studentId=...[&topic=...]` returns *needs_more_practice / progressing / ready_for_next_topic* from a scikit-learn Random Forest (`ml/`). **The shipped model is trained on simulated students and is a demonstration only.** Retrain on real data (`GETTING_STARTED.md` section 9).
* **Evaluation (Phase 6).** `npm run eval:system` writes `eval/REPORT.md`; `npm run eval:latency`, `eval:asr`, and teacher rating sheets cover the rest. The report lists what has *not* been measured.

## Current scope and limitations

- No student login, server-side student profile, or server-side performance database; progress and rewards are local to the browser.
- The lesson API currently has no authentication or rate limiting. Although retrieval responses omit answer keys, anyone able to call the answer endpoint can submit guesses and observe whether they are correct; response filtering alone is not access control.
- Retrieval is keyword + topic based over ~13 hand-written cards (no embeddings, no vector database). It was scored on a developer-written query set only, not on real children's messages; see [When to add a vector database](#when-to-add-a-vector-database). The existing Talk voice endpoint does not use retrieval yet.
- The server reads the curriculum at startup; run `npm run curriculum:build` after editing `data/*.json` and restart the server.
- Khmer explanations, objectives and card text were drafted by AI and are marked `auto_template` until a Khmer-speaking teacher reviews them.
- Lessons 2 and 3 are still the 6-question placeholders.
- Gemini-backed features require a working API key, model access, and network connectivity. The core question retrieval and deterministic scoring do not use an LLM.

## Team workflow

Each owner edits their assigned `data/lesson_N.json` to reduce merge conflicts, then runs `npm run curriculum:build && npm run curriculum:check` before committing. Keep IDs unique across courses and set `topic` where possible. New topics need an objective in `curriculum/authoring/lesson_meta.json` and a card in `curriculum/authoring/concepts.authored.json`.
