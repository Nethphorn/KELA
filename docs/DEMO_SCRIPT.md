# KELA Prototype Demo: Video Script (about 4:30)

Plain talking voice. Words in **[brackets]** are what to do or show on screen. Lines in quotes are what you say.
Speak slowly. About 640 spoken words, so it should land between 4 and 5 minutes. Pauses while waiting for the board to answer are part of the time.

## Before you hit record

- Laptop server running with `HOST=0.0.0.0 npm start` (plus Ollama, local STT and TTS servers).
- `include/secrets.h` has the right `WIFI_SSID` / `WIFI_PASS` for the network you'll record on, and the laptop is on that same network. Flash it before recording.
- Board powered, on Wi-Fi, and showing the Home screen.
- Terminal with the server log visible next to the camera view. This is how viewers *see* the requests arrive.
- Camera on the board, and a second capture of the laptop screen (picture-in-picture is fine).
- Speaker volume up. Mic is the INMP441, so talk 10-20 cm from the board.
- Do one dry run of Talk first so the models are warm. The first call is the slowest.

---

## 0:00 - 0:30  Intro and the big picture

**[Show the whole setup: board, speaker, mic, laptop]**

"Hi, this is KELA. It's a small learning device for kids, mainly math, in Khmer. The device is an ESP32 with a touchscreen, a little speaker and a microphone.

The important thing is the ESP32 is small. It can't run AI and it can't even draw Khmer text on its own. So it does the simple jobs: show the screen, feel your touch, record your voice, play sound. The thinking happens on the laptop server. I'll show you exactly how they talk to each other."

**[Show a simple diagram if you have one: Board → Wi-Fi → Server → AI models → back to Board]**

"Think of it as the board being the face and ears, and the server being the brain."

---

## 0:30 - 1:15  Startup and Home screen

**[Power on the board, show the log]**

"First, I turn it on. The Wi-Fi name and password are already saved inside the board's code, so it connects by itself. I don't have to type anything. It's the same Wi-Fi network as my laptop, so the two can see each other.

Once it's online, it asks the server: 'what lessons do you have?' That's a GET request to `/api/device/lessons`."

**[Point at the server log line showing the request]**

"See this line in the log? That's the board asking. Every request carries a secret device key in the header, so the server only answers our board and not random people."

**[Home screen appears with the cat and the lesson card]**

"And here's the home screen with the course list that came back."

---

## 1:15 - 2:30  Quiz: touch, question, answer

**[Tap Lessons, pick a lesson, start practice]**

"Let's do a quiz. I tap a lesson. The board asks the server for questions: `GET /api/device/questions`. The server sends back a small package, the question, four answer choices, and the number picture."

**[Question appears. Point at the Khmer text]**

"Now this part is the clever bit. See the Khmer text? The ESP32 can't shape Khmer letters properly, things like the stacked letters and the vowels that go in front. So the server draws the Khmer sentence as a tiny picture, and sends the picture over. The board just shows it. That's the `/api/device/km` call in the log."

**[Tap the speaker icon]**

"If I tap the speaker, the board asks the server to read the question aloud. The server turns text into voice and streams it back sentence by sentence. So you hear the first sentence quickly instead of waiting for everything."

**[Tap a wrong answer]**

"Now I pick a wrong answer. The board sends my choice to `/api/device/answer`. Notice the board doesn't know the right answer. Only the server does. That way a kid can't peek at it."

**[Card turns red and shakes]**

"Wrong, so it shakes and says try again."

**[Tap the light bulb for a hint]**

"If I'm stuck I tap the light bulb. That goes to `/api/device/hint`. The server finds the matching lesson notes, asks the AI model for a hint, and checks that the hint doesn't give away the answer."

**[Tap the right answer]**

"And the right answer. Green, the cat bounces, and I get points."

---

## 2:30 - 4:00  Talk with KELA (main feature)

**[Open Talk screen]**

"Now the best part. Talk with KELA. I hold the cat, speak, and let go."

**[Hold, say a question in Khmer, e.g. "Why is the first 7 worth 70,000?"]**

**[While holding: screen shows listening]**

"While I hold, the microphone is recording. The mic sends sound to the board, and the board saves it as a short audio clip."

**[Release. Screen shows thinking. Point at the log]**

"When I let go, the board sends the audio to the server, `POST /api/device/talk`. Here's what happens next, step by step.

One: speech-to-text. A speech model on the laptop turns my voice into words.
Two: the server looks up the lesson notes that match my question.
Three: the language model, Gemma, writes a short, kid-friendly answer using those notes.
Four: the server checks the answer for mistakes before sending anything."

**[Reply text appears in chat bubble]**

"Here's the reply in the bubble. That's again a picture of Khmer drawn by the server.

Then the board calls `/api/device/say`. The server turns the reply into voice and sends it back as plain audio, and the board plays it through the speaker."

**[KELA speaks]**

**[Optionally ask one follow-up]**

"I can ask a follow-up and it remembers the last few turns, so it feels like a real conversation. It forgets after a while and it doesn't keep my recordings."

---

## 4:00 - 4:30  Result, recap, wrap-up

**[Go back, finish a quiz, show Result screen]**

"When I finish a quiz I get stars and a score. The progress is saved on the board itself.

So to recap: I touch, the board talks over Wi-Fi to the laptop server. The server does the heavy work, drawing Khmer, checking answers, speech, and the AI tutor, and sends small answers back. That keeps the board cheap and the kid's answers safe on the server.

Thanks for watching."

---

## Cheat sheet: "who talks to who" (keep off-screen for reference)

| User does | Board sends | Server does | Board gets back |
|---|---|---|---|
| Power on | `GET /api/device/lessons` | reads curriculum | course list |
| Open a lesson | `GET /api/device/questions` | picks and shuffles questions | question, options |
| See Khmer text | `POST /api/device/km` | draws Khmer into a bitmap | small image |
| Tap a choice | `POST /api/device/answer` | checks against hidden answer key | correct or not, feedback |
| Tap hint | `POST /api/device/hint` | finds lesson notes, asks Gemma, blocks answer leaks | hint text |
| Tap speaker | `POST /api/device/say` | text-to-speech, streamed by sentence | 16 kHz audio |
| Hold and speak | `POST /api/device/talk` (audio) | speech-to-text, lesson lookup, Gemma | what it heard, reply text |

All calls: Wi-Fi, HTTP or HTTPS (Tailscale), header `X-Device-Key`.

Hardware: ESP32-2432S028R (touch via XPT2046), INMP441 I2S mic (GPIO 22/27/35), speaker on GPIO26.
Server models (from `.env`): local speech-to-text and text-to-speech, `gemma3:4b` through Ollama.

## If something goes wrong on camera

- Board won't join Wi-Fi: check the SSID/password in `secrets.h` and that the network is 2.4 GHz (the ESP32 can't use 5 GHz). Only if it still fails, the board shows its own "KELA-Setup" hotspot (password `kela1234`) as a backup. Don't use that on camera unless you have to.
- Board slow or "can't reach": say "the first request is warming up the models" and retry. Don't cut, the log helps show it's real.
- Talk heard nothing: speak closer to the mic, hold the cat a full second before speaking.
- Using the Tailscale address is about 3 s per request, the LAN address is about 0.1 s. Use the LAN address for recording if both are available.
