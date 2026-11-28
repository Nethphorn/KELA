// KELA voice mode: a hands-free spoken conversation, like a phone call - no chat text on screen.
//
// The microphone stays open. A small voice-activity detector (loudness against the room's own noise level) notices
// when the child starts and stops talking, so nobody taps "send": ~0.8 s of silence ends a turn. The audio is kept as
// raw PCM with ~0.4 s of pre-roll (the first syllable is never cut). Streaming ASR transcribes it while the child is
// still talking (/api/talk/partial, live caption); when that text already covers the whole turn it is sent instead of
// audio, otherwise the turn goes as a 16 kHz WAV to /api/talk/stream
// (speech -> text -> Gemma, no lesson lookup -> checked sentences). The reply streams back sentence by sentence and\n// each one is spoken as soon as it arrives, so KELA starts talking while Gemma is still writing.
// States (data-state on #voiceMode, shown as a step strip): idle (mic open, waiting) -> listening (child talking) ->
// processing (speech -> text) -> thinking (Gemma) -> speaking (KELA's voice); interrupted = the child talked over KELA:
// playback and Gemma stop at once and the new speech is captured. paused = nobody spoke for a while (tap to resume).
// Talking over KELA (or tapping the orb or Stop) stops her and listens. The child sees KELA's face and one line for
// the state; the recognised question and KELA's reply are shown as captions underneath, and Replay plays the last
// reply again from the audio cache.
//
// Uses from app.js: $, Voice, STUDENT_ID, COURSE, micErrorText, paintMascots, setMood, noteVoiceTurn.

const VM = {
  state: 'off', // off | idle | listening | processing | thinking | speaking | interrupted | paused
  ctx: null, stream: null, node: null, src: null,
  history: [], token: 0,
  pre: [], frames: [], floor: 0.01, loud: 0, quiet: 0, idleSince: 0, speechFrames: 0,
  // streaming ASR, per turn: lastLoud = frame count up to the last speech frame; partial = newest result
  // {text, upTo}; pending = the in-flight request {upTo, promise}; partialOff = the server has no local STT
  turn: 0, lastLoud: 0, partial: null, pending: null, sentUpTo: 0, partialOff: false,
};

const VM_TEXT = {
  idle: ['និយាយមកបាន ខ្ញុំកំពុងរង់ចាំ…', 'Waiting… start talking any time'],
  listening: ['ខ្ញុំកំពុងស្តាប់…', "I'm listening…"],
  processing: ['ខ្ញុំកំពុងស្តាប់ពាក្យរបស់អ្នក…', 'Turning your words into text…'],
  thinking: ['ចាំខ្ញុំគិតបន្តិច!', 'Let me think about that!'],
  speaking: ['KELA កំពុងពន្យល់…', 'KELA is explaining… talk any time to interrupt'],
  interrupted: ['អូខេ! ខ្ញុំឈប់ហើយ និយាយមក…', 'Okay, I stopped. Go ahead!'],
  paused: ['ចុចលើ KELA ដើម្បីនិយាយ', 'Tap KELA to talk again'],
};
const VM_MOOD = { idle: 'happy', listening: 'listen', processing: 'think', thinking: 'think', speaking: 'talk', interrupted: 'listen', paused: 'happy' };
const INTERRUPTED_SHOW_MS = 900; // how long the "interrupted" state stays visible while the new speech is captured
const FRAME = 2048;            // samples per analysis frame (~43 ms at 48 kHz)
const PRE_ROLL_FRAMES = 10;    // ~0.4 s kept from before speech starts
const START_FRAMES = 3;        // ~130 ms above threshold = the child started talking
const END_SILENCE_MS = 800;    // this much quiet after speech = turn over
const MIN_SPEECH_MS = 350;     // shorter is a cough or a click, not a question
const MAX_TURN_MS = 12_000;    // one turn is at most 12 s
const IDLE_PAUSE_MS = 25_000;  // nobody spoke for 25 s: pause (mic level still shown, tap to resume)
const BARGE_IN_FRAMES = 7;     // ~300 ms of loud speech while KELA talks = interrupt her
// Streaming ASR: while the child talks, the audio so far is transcribed every PARTIAL_EVERY_MS (live caption), and
// once more PAUSE_PARTIAL_MS into a pause. That last one runs during the END_SILENCE_MS wait, so when the turn ends
// its text is usually ready and covers all the speech: the turn then sends text, not audio, and skips STT entirely.
const PARTIAL_EVERY_MS = 700;
const PAUSE_PARTIAL_MS = 250;
const PARTIAL_WAIT_MS = 1500;  // at turn end, wait at most this long for an in-flight partial that covers the speech

function vmSet(state) {
  VM.state = state;
  const box = $('voiceMode');
  box.dataset.state = state;
  const [km, en] = VM_TEXT[state] || ['', ''];
  $('vmState').textContent = km;
  $('vmStateEn').textContent = en;
  $('vmErrDetail').hidden = true;
  setMood(box.querySelector('[data-mascot]'), VM_MOOD[state] || 'happy');
  if (state === 'idle' || state === 'paused') VM.idleSince = performance.now();
}

async function openVoiceMode() {
  if (VM.state !== 'off') return;
  $('voiceMode').hidden = false;
  paintMascots($('voiceMode'));
  if (!$('vmWave').children.length) {
    $('vmWave').innerHTML = Array.from({ length: 24 }, (_, i) => `<i style="--k:${(0.35 + 0.65 * Math.abs(Math.sin(i * 1.7))).toFixed(2)}"></i>`).join('');
  }
  $('vmCaptions').hidden = true; $('vmYou').textContent = ''; $('vmKela').textContent = '';
  VM.lastReply = null; $('vmReplay').disabled = true;
  vmSet('idle');
  $('vmState').textContent = 'សួស្តី! តើអ្នកចង់រៀនអ្វីថ្ងៃនេះ?';
  $('vmStateEn').textContent = 'Hi! What would you like to learn today? (opening the microphone…)';
  if (!navigator.mediaDevices?.getUserMedia) { vmError('Microphone is not supported in this browser'); return; }
  try {
    // Echo cancellation keeps KELA's own voice (from the speakers) from counting as the child talking.
    VM.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (error) { vmError(micErrorText(error)); return; }
  if ($('voiceMode').hidden) { VM.stream.getTracks().forEach((t) => t.stop()); return; } // closed while asking
  VM.ctx = new (window.AudioContext || window.webkitAudioContext)();
  VM.src = VM.ctx.createMediaStreamSource(VM.stream);
  VM.node = VM.ctx.createScriptProcessor(FRAME, 1, 1);
  VM.node.onaudioprocess = (e) => onFrame(new Float32Array(e.inputBuffer.getChannelData(0)));
  VM.src.connect(VM.node);
  VM.node.connect(VM.ctx.destination); // ScriptProcessor only runs when connected; it outputs silence
  VM.history = [];
  VM.token++;
  vmSet('idle');
}

function closeVoiceMode() {
  stopKela();
  VM.node?.disconnect(); VM.src?.disconnect();
  VM.ctx?.close().catch(() => {});
  VM.stream?.getTracks().forEach((t) => t.stop());
  Object.assign(VM, { ctx: null, stream: null, node: null, src: null, pre: [], frames: [], history: [] });
  VM.state = 'off';
  $('voiceMode').hidden = true;
}

function vmError(message) {
  VM.state = 'paused';
  $('voiceMode').dataset.state = 'error';
  $('vmState').textContent = 'អូ! តោះសាកម្តងទៀត។';
  $('vmStateEn').textContent = "Oops! Let's try again.";
  $('vmErrDetail').textContent = message;
  $('vmErrDetail').hidden = false;
  setMood($('voiceMode').querySelector('[data-mascot]'), 'oops');
}

function onFrame(frame) {
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
  const rms = Math.sqrt(sum / frame.length);
  $('voiceMode').style.setProperty('--lvl', Math.min(1, rms / 0.12).toFixed(3));
  const threshold = Math.max(0.012, VM.floor * 3);

  if (VM.state === 'speaking') {
    // Interrupt only on clearly louder, sustained speech (echo cancellation removes most of KELA's own voice).
    VM.loud = rms > Math.max(threshold * 2.5, 0.05) ? VM.loud + 1 : 0;
    remember(frame);
    if (VM.loud >= BARGE_IN_FRAMES) { stopKela(); startHearing(true); } // barge-in
    return;
  }
  if (VM.state === 'idle') {
    if (rms < threshold) VM.floor = VM.floor * 0.95 + rms * 0.05; // learn the room's noise level while quiet
    VM.loud = rms > threshold ? VM.loud + 1 : 0;
    remember(frame);
    if (VM.loud >= START_FRAMES) startHearing();
    else if (performance.now() - VM.idleSince > IDLE_PAUSE_MS) vmSet('paused');
    return;
  }
  if (VM.state === 'listening' || VM.state === 'interrupted') {
    VM.frames.push(frame);
    if (rms > threshold * 0.6) { VM.quiet = 0; VM.speechFrames++; VM.lastLoud = VM.frames.length; } else VM.quiet++;
    const ms = (n) => (n * FRAME * 1000) / VM.ctx.sampleRate;
    if (ms(VM.quiet) >= END_SILENCE_MS || ms(VM.frames.length) >= MAX_TURN_MS) {
      const frames = VM.frames;
      VM.frames = [];
      if (ms(VM.speechFrames) < MIN_SPEECH_MS) { clearPartialCaption(); vmSet('idle'); return; } // a cough, not a question
      sendTurn(frames, VM.turn, VM.lastLoud);
      return;
    }
    // Streaming ASR: one request at a time; a new one when enough new audio arrived, or right as a pause begins.
    if (!VM.partialOff && !VM.pending) {
      const pauseStarted = VM.quiet > 0 && ms(VM.quiet) >= PAUSE_PARTIAL_MS && VM.sentUpTo < VM.lastLoud;
      if (pauseStarted || ms(VM.frames.length - VM.sentUpTo) >= PARTIAL_EVERY_MS) requestPartial();
    }
  }
}

// Streaming ASR: transcribe everything heard so far in this turn. The whole turn is re-sent (at most 12 s, 16 kHz:
// cheap on localhost) so the CTC model always sees full context and never stitches words cut at a chunk edge.
function requestPartial() {
  const turn = VM.turn, upTo = VM.frames.length;
  VM.sentUpTo = upTo;
  const form = new FormData();
  form.append('audio', toWav(VM.frames.slice(0, upTo), VM.ctx.sampleRate), 'partial.wav');
  const promise = fetch('/api/talk/partial', { method: 'POST', body: form })
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null)
    .then((out) => {
      if (out && out.enabled === false) VM.partialOff = true; // no local STT on the server: stop asking
      // a partial the recogniser itself is unsure of is only a caption: the turn then sends audio, so the server can
      // use the fallback or ask the child to repeat
      const text = (out?.text || '').trim();
      const usable = !['low', 'unintelligible'].includes(out?.tier);
      if (turn === VM.turn) {
        if (VM.pending?.promise === promise) VM.pending = null;
        if (text && (!VM.partial || upTo >= VM.partial.upTo)) {
          VM.partial = { text, upTo, usable };
          if (VM.state === 'listening' || VM.state === 'interrupted') { // live caption while the child is still talking
            $('vmCaptions').hidden = false; $('vmYou').textContent = text; $('vmYou').classList.add('partial'); $('vmKela').textContent = '';
          }
        }
      }
      return text ? { text, upTo, usable } : null;
    });
  VM.pending = { upTo, promise };
}

// At the end of a turn: the transcript streaming ASR already has for ALL of the speech, or null (then send audio).
async function streamedTranscript(turn, lastLoud) {
  if (turn !== VM.turn) return null;
  if (VM.partial && VM.partial.upTo >= lastLoud) return VM.partial.usable === false ? null : VM.partial.text;
  const pending = VM.pending;
  if (!pending || pending.upTo < lastLoud) return null;
  const out = await Promise.race([pending.promise, new Promise((r) => setTimeout(() => r(null), PARTIAL_WAIT_MS))]);
  return out && out.upTo >= lastLoud && out.usable !== false ? out.text : null;
}

function clearPartialCaption() {
  if ($('vmYou').classList.contains('partial')) { $('vmYou').textContent = ''; $('vmYou').classList.remove('partial'); }
}

function remember(frame) {
  VM.pre.push(frame);
  if (VM.pre.length > PRE_ROLL_FRAMES) VM.pre.shift();
}

function startHearing(interrupted = false) {
  VM.frames = VM.pre.slice();
  VM.pre = [];
  VM.loud = 0; VM.quiet = 0; VM.speechFrames = START_FRAMES;
  VM.turn++; VM.lastLoud = VM.frames.length; VM.partial = null; VM.pending = null; VM.sentUpTo = 0;
  vmSet(interrupted ? 'interrupted' : 'listening');
  if (interrupted) {
    const turn = VM.turn;
    setTimeout(() => { if (VM.state === 'interrupted' && VM.turn === turn) vmSet('listening'); }, INTERRUPTED_SHOW_MS);
  }
}

async function sendTurn(frames, turn, lastLoud) {
  const token = ++VM.token;
  const ctrl = new AbortController();
  VM.abort = () => ctrl.abort(); // interrupting or closing stops Gemma on the server too
  vmSet('processing'); // speech -> text first
  const said = [];
  // Each sentence starts synthesising the moment it arrives; they play strictly in order.
  let playing = Promise.resolve();
  const play = (text) => {
    const audio = Voice.blob(text);
    audio.catch(() => {});
    playing = playing.then(async () => {
      if (token !== VM.token) return;
      const blob = await audio;
      if (token !== VM.token) return;
      if (VM.state === 'thinking' || VM.state === 'processing') { vmSet('speaking'); VM.loud = 0; VM.pre = []; }
      await Voice.play(blob, text).catch(() => {});
    });
  };
  let transcript = '';
  try {
    const form = new FormData();
    const streamed = await streamedTranscript(turn, lastLoud);
    if (token !== VM.token) return; // interrupted or closed while waiting for the last partial
    if (streamed) { form.append('transcript', streamed); vmSet('thinking'); } // streaming ASR covered the whole turn: skip STT
    else form.append('audio', toWav(frames, VM.ctx.sampleRate), 'talk.wav');
    form.append('history', JSON.stringify(VM.history));
    if (STUDENT_ID) form.append('studentId', STUDENT_ID);
    const res = await fetch('/api/talk/stream', { method: 'POST', body: form, signal: ctrl.signal });
    if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done || token !== VM.token) break;
      buf += value;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const event = JSON.parse(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        if (event.type === 'transcript') {
          transcript = event.text;
          if (VM.state === 'processing') vmSet('thinking'); // text is known: Gemma is working now
          $('vmCaptions').hidden = false; $('vmYou').textContent = transcript; $('vmYou').classList.remove('partial'); $('vmKela').textContent = '';
        } else if (event.type === 'sentence') {
          said.push(event.text); play(event.text);
          $('vmCaptions').hidden = false; $('vmKela').textContent = said.join(' ');
        }
        else if (event.type === 'error') throw new Error(event.error);
        else if (event.type === 'done') console.debug('voice turn', event.timings);
      }
    }
    if (!said.length && token === VM.token) throw new Error('no reply');
  } catch (error) {
    if (token !== VM.token) return;
    console.warn('voice mode:', error.message);
    const sorry = 'សូមអភ័យទោស ខ្ញុំមានបញ្ហាបន្តិច។ សូមនិយាយម្តងទៀត។';
    play(sorry);
    $('vmCaptions').hidden = false; $('vmKela').textContent = sorry;
  }
  if (said.length) { VM.lastReply = [...said]; $('vmReplay').disabled = false; }
  if (transcript.trim() && said.length) {
    VM.history = [...VM.history, { role: 'user', text: transcript }, { role: 'model', text: said.join(' ') }].slice(-6);
    if (typeof noteVoiceTurn === 'function') noteVoiceTurn();
  }
  await playing;
  // Done speaking (not interrupted, not closed): listen for the next turn.
  if (token === VM.token && ['speaking', 'thinking', 'processing'].includes(VM.state)) vmSet('idle');
}

function stopKela() {
  VM.token++;
  VM.abort?.(); VM.abort = null;
  Voice.token++; Voice.current?.pause();
}

// Float32 frames at the context rate -> 16 kHz 16-bit mono WAV (what the speech recogniser works at; ~32 kB/s).
function toWav(frames, rate) {
  const n = frames.reduce((a, f) => a + f.length, 0);
  const all = new Float32Array(n);
  let o = 0;
  for (const f of frames) { all.set(f, o); o += f.length; }
  const ratio = rate / 16000, len = Math.floor(n / ratio);
  const pcm = new Int16Array(len);
  for (let i = 0; i < len; i++) {
    const a = Math.floor(i * ratio), b = Math.min(n, Math.floor((i + 1) * ratio));
    let s = 0;
    for (let j = a; j < b; j++) s += all[j];
    pcm[i] = Math.max(-1, Math.min(1, s / Math.max(1, b - a))) * 32767;
  }
  const buf = new ArrayBuffer(44 + pcm.byteLength), v = new DataView(buf);
  const str = (off, s) => [...s].forEach((c, i) => v.setUint8(off + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + pcm.byteLength, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, pcm.byteLength, true);
  new Int16Array(buf, 44).set(pcm);
  return new Blob([buf], { type: 'audio/wav' });
}

// The orb: tap while KELA speaks = interrupt and listen; tap while paused = listen again.
$('vmOrb').addEventListener('click', () => {
  if (['speaking', 'thinking', 'processing'].includes(VM.state)) { stopKela(); VM.pre = []; vmSet('idle'); }
  else if (VM.state === 'paused') { VM.pre = []; vmSet('idle'); }
});
$('vmEnd').addEventListener('click', closeVoiceMode);

// Replay KELA's last answer (sentences come from Voice's audio cache, so it starts at once).
async function vmReplay() {
  if (!VM.lastReply?.length || VM.state === 'off') return;
  stopKela();
  const token = VM.token;
  vmSet('speaking'); VM.loud = 0; VM.pre = [];
  for (const text of VM.lastReply) {
    let blob;
    try { blob = await Voice.blob(text); } catch { break; }
    if (token !== VM.token) return;
    await Voice.play(blob, text).catch(() => {});
    if (token !== VM.token) return;
  }
  if (token === VM.token) vmSet(VM.stream ? 'idle' : 'paused');
}
$('vmReplay').addEventListener('click', vmReplay);
$('vmStop').addEventListener('click', () => { stopKela(); VM.pre = []; vmSet(VM.stream ? 'idle' : 'paused'); });
// Try again: listen again, or reopen the microphone if it never opened.
$('vmRetry').addEventListener('click', () => {
  if (!VM.stream) { closeVoiceMode(); openVoiceMode(); return; }
  VM.pre = []; vmSet('idle');
});
$('talkBtn').addEventListener('click', openVoiceMode);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && VM.state !== 'off') closeVoiceMode(); });
