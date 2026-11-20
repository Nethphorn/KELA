# KELA frontend: integration points

The frontend is plain HTML, CSS and JavaScript with no framework or build step. `server.js` serves exactly four public files: `index.html`, `styles.css`, `app.js` and `voice-mode.js`. The redesign keeps all of its code in those four files, so no server route had to change.

A copy of the pre-redesign frontend is kept in `var/frontend-backup-2026-11-19/`, which git ignores.

## Server calls (unchanged)

| Call | Used by | Request body |
|---|---|---|
| `GET /api/courses/:id` (ids 1–3) | Home, Learn, Practice, lessons | none |
| `POST /api/lessons/:qid/answer` | Every answer in practice and challenge | `{ selectedAnswer, studentId }` |
| `POST /api/lessons/:qid/explanation` | After a wrong answer | `{ selectedAnswer }` |
| `POST /api/tutor` | Hint prefetch and hint tap | `{ mode: 'hint', questionId, hintLevel, prefetch: true }` or `{ mode: 'hint', questionId, hintLevel, studentId }` |
| `POST /api/tts` | Listen buttons, hints, voice mode | `{ text }` |
| `POST /api/transcribe` | "Say my answer" | form: `audio`, `options` |
| `POST /api/talk/stream` | Talk with KELA | form: `audio`, `history`, `studentId` |
| `GET /api/recommendation?studentId=` | Parent page (newly used, existing route) | none |
| `DELETE /api/students/:id` | Parent page delete button (newly used, existing route) | none |

`selectedAnswer` is always the original option index (`opts[k].index`), as before. Grading, answer keys and explanations stay on the server.

The `Voice` object (TTS playback, sentence streaming, recording for `/api/transcribe`), `parseApiError`, `micErrorText` and `fetchHint` are copied unchanged from the previous `app.js`. The voice-mode pipeline is also unchanged: voice detection, WAV encoding, the stream protocol, barge-in and history. Only its screen changed. It now shows captions of the recognised question and the reply, plus Stop, Replay and Try again buttons.

## Data stored in the browser

There is no login. Progress has always lived in `localStorage`.

| Key | Status | Content |
|---|---|---|
| `kela_student_id` | existing | random pseudonymous id sent to the server |
| `kela.sec` | existing, same format | best challenge % per course section |
| `kela.xp`, `kela.coins` | existing | rewards: 10 XP and 5 coins per correct answer, XP capped at 500. New users now start at 0 instead of the old placeholder 340 / 1250. |
| `kela.log` | new | finished sessions `{ t, course, section, label, score, total, pct }` |
| `kela.answers` | new | first-try results `{ t, q, course, topic, ok }`, latest 1000 |
| `kela.missed` | new | questions missed on the first try, cleared when answered correctly |
| `kela.profile` | new | child's chosen name and colour |
| `kela.talks`, `kela.last` | new | voice-turn count, last lesson opened |

Streaks, badges, topic accuracy, the weekly chart and the parent page are calculated only from these records. They start empty for every user, including existing users, because the old app did not record this history.

## Design

Khmer is the interface language: navigation, headings, buttons and feedback are Khmer, with English only as a secondary line for lesson titles and the curriculum notes. Answer options use the textbook letters ក ខ គ ឃ. Illustrations are inline SVG in one style (flat fill, ink outline): bundles of ten sticks for place value, cakes for fractions, apples for addition. A small kbach-style band is the only decorative motif.

## Lesson stages

Each course section opens as Explore → Discover → Learn → Practice → Challenge → Earn.

- **Explore and Discover** are drawn in the browser from one real question in the section, chosen by `pickExample()`. There are five kinds: place value, fractions, column addition, rounding and comparing. That question is left out of the section's practice and challenge when there are enough other questions.
- **Learn** shows the section's curriculum note and objectives from `/api/courses`.
- **Practice** gives three questions with retries. Retries are graded by the server and logged as further attempts. Practice does not save scores or give XP.
- **Challenge** keeps the previous rules: five questions, one try each, best score saved in `kela.sec`.
- **Earn** shows the real score. Stars come from the score: 1 at the pass mark, 2 at 80% or more, 3 at 100%.

## Known gaps

- There is no login, student accounts, grade level or parent authentication in the existing app. The parent page is an unprotected view of this browser's data.
- No lessons are locked, because the existing logic never locked them. The journey shows completed, in progress, up next and not started.
- The Talk with KELA stream does not take lesson context, so "Ask KELA" inside a lesson opens the same voice conversation. Hints inside questions still send the question id and hint level.

## Speech environment

The Python environments used to live inside the OneDrive folder. OneDrive deleted or evicted files inside them, so the speech server crashed (missing PyTorch files) and then hung reading online-only files. The speech environment now lives at `~/.venvs/kela-speech`, and `.venv-speech` is a symlink to it, so `npm run serve:speech` works unchanged. The old copy is kept as `.venv-speech.broken-onedrive` and can be deleted. `.venv-mlx` (Gemma) is still inside OneDrive and can break the same way.
