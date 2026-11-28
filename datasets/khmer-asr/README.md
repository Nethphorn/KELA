# KELA Khmer ASR dataset

Real recordings of Cambodian speakers, children above all, for evaluating and fine-tuning KELA's speech recogniser.
**This folder is empty of audio on purpose: no recordings exist yet, and nothing here may be synthetic or invented.**

```
raw/<batch>/metadata.jsonl + audio/   what you collected (never modified by any script)
processed/                            16 kHz mono copies, silence-trimmed      (speech/prepare_khmer_asr.py)
train/ validation/ test/              manifest.jsonl per split, split BY SPEAKER
test/challenge.jsonl                  hard cases: noisy rooms, unclear child speech
metadata/all.jsonl, quarantine.jsonl  every row + check results; rejected rows with reasons
metadata/recording_prompts.csv        what to ask children to say (categories A-D)
reports/quality_report.md             counts, speakers, leakage check, flags
```

## Collecting (with consent)

1. Written guardian consent and the child's assent; give each a `consent_id`. Audio of children is personal data:
   store it encrypted, never commit it, and do not send it to Gemini unless the consent covers that.
2. Target for a trustworthy test set: **>= 10 child speakers not used in training, >= 150 clips**; for training,
   as many more speakers as possible (each child 15-40 clips). Mix ages 6-12, girls and boys, regions/accents.
3. Record in real conditions: the classroom, the tablet KELA runs on, 20-80 cm from the mic. Mark noisy rooms
   (`environment: "classroom_noisy"`) - they go to the challenge set.
4. Use `recording_prompts.csv`, but **FREE** rows and natural follow-ups matter most: children rarely say a prompt verbatim.

## Transcription conventions (the transcript must match what was SAID, not the prompt)

- Khmer script, Unicode NFC (scripts normalise; type normally).
- Numbers as spoken words: a child saying "ប្រាំបី" is written `ប្រាំបី`, not `8`.
- English words in Latin letters as said: `multiplication`, `Grade 2` -> write `grade two` if the number was said in English.
- Hesitations and repetitions as said (`ខ្ញុំ... ខ្ញុំគិតថា`); self-corrections kept. Unintelligible parts: drop the clip
  from training, or put it in the challenge set with `"notes": "partly unintelligible"`.
- A second person listens and sets `"verified": true, "verified_by": "<id>"`. Unverified rows are quarantined.

## Build

```bash
.venv-speech/bin/python speech/prepare_khmer_asr.py --align-check models/khm-asr-ft
```
