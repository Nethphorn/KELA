# Khmer speech models: evaluation notes (Phase 4)

## Current setup (no Gemini)

| Role | Model | Licence | Measured on M2 CPU |
|---|---|---|---|
| STT | [`Darayut/Omnilingual-ASR-Khm`](https://huggingface.co/Darayut/Omnilingual-ASR-Khm) (CTC on Meta omniASR 300M; card reports CER 2.2% val / 12% FLEURS) | MIT | ~0.2 s per 2–3 s clip; 11 s cold load |
| TTS | [`sengtha/khmer-tts-female-v2`](https://huggingface.co/sengtha/khmer-tts-female-v2) (female VITS, ONNX) | CC-BY-SA 4.0: credit the DDD-Cambodia corpus, share derivatives alike | ~0.1–0.6 s per sentence |

**Answer matching** (`/api/transcribe`) does not string-match the free transcript any more. The model writes numbers
inconsistently ("ប្រាំបី" -> "5 3", "បីរយ" -> "300", "បួន" -> "4ន"), so `POST /v1/audio/match` scores the audio against
every way of saying each option (digits, ពាន់-style and ម៉ឺន-style words, word/digit mixes, ក/ខ/គ/ឃ, ធំជាង/តូចជាង/ស្មើ;
see `speech/khmer_text.py`) with CTC and picks the likeliest. It answers null ("say it again") when the winner's
posterior is below `STT_MATCH_MIN_POSTERIOR` (0.85) or the audio fits no option. On 90 synthetic clips that threshold gave
~5% wrong, ~50% right, the rest "again"; retune it on real recordings with `scripts/eval-asr.mjs`.

`Qwen/Qwen3-ASR-0.6B` was considered and rejected: Khmer is not one of its 30 supported languages, and it was slow here.

```bash
brew install ffmpeg libsndfile
uv venv --python 3.12 .venv-speech            # fairseq2 needs Python 3.10-3.12
uv pip install --python .venv-speech -r speech/requirements.txt
uv pip install --python .venv-speech --no-deps omnilingual-asr==0.1.0
npm run serve:speech                           # first run downloads ~2.5 GB
```

`.env`: `TALK_PIPELINE=modular`, `STT_PROVIDERS=local`, `TTS_PROVIDERS=local`, `STT_BASE_URL`/`TTS_BASE_URL=http://127.0.0.1:8100/v1`.

**Fine-tuning the ASR** on your own recordings (CSV `audio_path,reference_text`, same as `eval-asr.mjs`; split by speaker):

```bash
npm run finetune:asr -- --train data/asr/train.csv --val data/asr/val.csv --out models/khm-asr-ft
STT_CHECKPOINT=models/khm-asr-ft npm run serve:speech
```

The architecture code is vendored at `speech/vendor/Omnilingual-ASR-Khm` (pinned commit `219e43a`); `speech/khm_asr.py` wraps it.

**Status: researched, not benchmarked.** The development sandbox has no GPU, no model downloads and no recordings of
children, so nothing below has been run by us. The point of this page is to tell you what to try and how to
decide, using `scripts/eval-asr.mjs`.

## Pipeline

```
Child speaks -> /api/talk (audio) -> STT chain -> detect language -> tutor (curriculum retrieval + Gemma)
             -> reply text (<= 3 sentences) -> browser calls /api/tts -> TTS chain -> KELA speaks
```

* STT and TTS are **chains**: `STT_PROVIDERS=local,gemini`, `TTS_PROVIDERS=local,gemini`. A provider that is not
  configured or fails is skipped; the response says which one answered (`providers.stt`, `X-TTS-Provider`, `fallback_used`).
* `TALK_PIPELINE=modular` switches `/api/talk` to this pipeline. The default stays the original single Gemini call so nothing breaks.
* If every STT provider fails the child hears a short "please say that again" instead of an error.
* Per-stage timings (`stt_ms`, `tutor_ms`, `total_ms`) come back with every reply and are stored.

## Candidates

| Role | Candidate | What we know | Open questions |
|---|---|---|---|
| STT | Whisper large-v3 / turbo (OpenAI, open weights) | Lists Khmer among supported languages, but quality is far below high-resource languages | Needs measuring on children |
| STT | Community Khmer Whisper fine-tunes on Hugging Face (several exist, e.g. `rinabuoy/whisper-*-khmer*`, `Hongleng/kasekor-asr`, `BuzzASR/khmer`) | Published WERs vary widely and some look unreliable (one reports ~97%) | Training data, licence, adult vs child speech: **verify each card** |
| STT | `facebook/mms-1b-all` (Meta MMS, CTC with language adapters) | Covers Khmer; CTC models are fast and need no segmenter | Licence is CC-BY-NC 4.0 as far as we know: **verify** |
| TTS | `facebook/mms-tts-khm` (VITS) | Official single-voice Khmer model, runs on CPU | Believed CC-BY-NC 4.0 (non-commercial): **verify**. Voice is adult-sounding, flat prosody |
| TTS | Gemini TTS (current) | Works today, hosted | Needs internet + API key + per-call cost |

We could not open the Hugging Face model cards from the sandbox (network allowlist), so licences and benchmark numbers
above come from search snippets and must be confirmed by you before any deployment.

## How to decide (the evaluation you need to run)

1. **Record a test set.** 150+ clips from at least 10 speakers in the target age range (with guardian consent),
   in the real classroom/tablet conditions. Mix: answers to questions ("សាមសិបប្រាំបីពាន់"), numbers, short questions to KELA.
   Do **not** train on these clips.
2. Write `eval/asr/manifest.csv` (columns in the header of `scripts/eval-asr.mjs`) and run
   `node scripts/eval-asr.mjs eval/asr/manifest.csv --providers local,gemini --out eval/asr/results.json`.
3. Compare **CER** (character error rate), not WER (Khmer has no spaces between words), plus **spoken-answer match
   rate** (did the transcript map to the right option?) and p50/p95 latency.
4. Suggested adoption bar (adjust with teachers): option-match >= 90% and p95 latency <= 3 s on the target device.
   Until a local model clears it, keep `gemini` in the chain after `local`.
5. For TTS: have 2-3 Khmer-speaking teachers rate 30 sentences for intelligibility and naturalness (1-5) in
   `eval/rubrics/khmer_quality.csv` (Phase 6) and test number reading ("38 000", "៤៦ ៣០៦") explicitly: number
   normalisation is a common failure.

## Running a local server

`speech/local_speech_server.py` exposes `/v1/audio/transcriptions` and `/v1/audio/speech` using Hugging Face
`transformers`. It is untested here. Alternatives that already speak the same API: `faster-whisper-server`/Speaches
(Whisper family) and whisper.cpp's server. Set `STT_BASE_URL`/`TTS_BASE_URL` to whatever you run.

## Privacy

Audio is never written to disk by KELA's Node server (memory only). Transcripts of children are **not** stored unless
`STORE_TRANSCRIPTS=1`. Students are random pseudonymous ids; `DELETE /api/students/:id` removes all of a student's events.
Sending audio to Gemini means sending a child's voice to a third party: get consent and check the data terms of your Gemini plan.
