// KELA voice mode: a hands-free spoken conversation, like a phone call - no chat text on screen.
//
// The microphone stays open. A small voice-activity detector (loudness against the room's own noise level) notices
// when the child starts and stops talking, so nobody taps "send": ~0.8 s of silence ends a turn. The audio is kept as
// raw PCM with ~0.4 s of pre-roll (the first syllable is never cut) and sent as a 16 kHz WAV to /api/talk/stream
// (speech -> text -> Gemma, no lesson lookup -> checked sentences). The reply streams back sentence by sentence and\n// each one is spoken as soon as it arrives, so KELA starts talking while Gemma is still writing.
// Talking over KELA (or tapping the orb or Stop) stops her and listens. The child sees KELA's face and one line for
// the state; the recognised question and KELA's reply are shown as captions underneath, and Replay plays the last
// reply again from the audio cache.
//
// Uses from app.js: $, Voice, STUDENT_ID, COURSE, micErrorText, paintMascots, setMood, noteVoiceTurn.

const VM = {
  state: 'off', // off | listening | hearing | thinking | speaking | paused
  ctx: null, stream: null, node: null, src: null,
  history: [], token: 0,
  pre: [], frames: [], floor: 0.01, loud: 0, quiet: 0, idleSince: 0, speechFrames: 0,
};

const VM_TEXT = {
  listening: ['ខ្ញុំកំពុងស្តាប់…', "I'm listening… ask me anything!"],
  hearing: ['ខ្ញុំកំពុងស្តាប់…', "I'm listening…"],
  thinking: ['ចាំខ្ញុំគិតបន្តិច!', 'Let me think about that!'],
  speaking: ['KELA កំពុងពន្យល់…', 'KELA is explaining… talk any time to interrupt'],
  paused: ['ចុចលើ KELA ដើម្បីនិយាយ', 'Tap KELA to talk again'],
};
const VM_MOOD = { listening: 'listen', hearing: 'listen', thinking: 'think', speaking: 'talk', paused: 'happy' };
const FRAME = 2048;            // samples per analysis frame (~43 ms at 48 kHz)
const PRE_ROLL_FRAMES = 10;    // ~0.4 s kept from before speech starts
const START_FRAMES = 3;        // ~130 ms above threshold = the child started talking
const END_SILENCE_MS = 800;    // this much quiet after speech = turn over
const MIN_SPEECH_MS = 350;     // shorter is a cough or a click, not a question
const MAX_TURN_MS = 12_000;    // one turn is at most 12 s
const IDLE_PAUSE_MS = 25_000;  // nobody spoke for 25 s: pause (mic level still shown, tap to resume)
const BARGE_IN_FRAMES = 7;     // ~300 ms of loud speech while KELA talks = interrupt her

function vmSet(state) {
  VM.state = state;
  const box = $('voiceMode');
  box.dataset.state = state;
  const [km, en] = VM_TEXT[state] || ['', ''];
  $('vmState').textContent = km;
  $('vmStateEn').textContent = en;
  $('vmErrDetail').hidden = true;
  setMood(box.querySelector('[data-mascot]'), VM_MOOD[state] || 'happy');
  if (state === 'listening' || state === 'paused') VM.idleSince = performance.now();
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
  vmSet('thinking');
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
  vmSet('listening');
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
    if (VM.loud >= BARGE_IN_FRAMES) { stopKela(); startHearing(); }
    return;
  }
  if (VM.state === 'listening') {
    if (rms < threshold) VM.floor = VM.floor * 0.95 + rms * 0.05; // learn the room's noise level while quiet
    VM.loud = rms > threshold ? VM.loud + 1 : 0;
    remember(frame);
    if (VM.loud >= START_FRAMES) startHearing();
    else if (performance.now() - VM.idleSince > IDLE_PAUSE_MS) vmSet('paused');
    return;
  }
  if (VM.state === 'hearing') {
    VM.frames.push(frame);
    if (rms > threshold * 0.6) { VM.quiet = 0; VM.speechFrames++; } else VM.quiet++;
    const ms = (n) => (n * FRAME * 1000) / VM.ctx.sampleRate;
    if (ms(VM.quiet) >= END_SILENCE_MS || ms(VM.frames.length) >= MAX_TURN_MS) {
      const frames = VM.frames;
      VM.frames = [];
      if (ms(VM.speechFrames) < MIN_SPEECH_MS) { vmSet('listening'); return; } // a cough, not a question
      sendTurn(frames);
    }
  }
}

function remember(frame) {
  VM.pre.push(frame);
  if (VM.pre.length > PRE_ROLL_FRAMES) VM.pre.shift();
}

function startHearing() {
  VM.frames = VM.pre.slice();
  VM.pre = [];
  VM.loud = 0; VM.quiet = 0; VM.speechFrames = START_FRAMES;
  vmSet('hearing');
}

async function sendTurn(frames) {
  const token = ++VM.token;
  const ctrl = new AbortController();
  VM.abort = () => ctrl.abort(); // interrupting or closing stops Gemma on the server too
  vmSet('thinking');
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
      if (VM.state === 'thinking') { vmSet('speaking'); VM.loud = 0; VM.pre = []; }
      await Voice.play(blob, text).catch(() => {});
    });
  };
  let transcript = '';
  try {
    const form = new FormData();
    form.append('audio', toWav(frames, VM.ctx.sampleRate), 'talk.wav');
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
          $('vmCaptions').hidden = false; $('vmYou').textContent = transcript; $('vmKela').textContent = '';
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
  if (token === VM.token && (VM.state === 'speaking' || VM.state === 'thinking')) vmSet('listening');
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
  if (VM.state === 'speaking' || VM.state === 'thinking') { stopKela(); VM.pre = []; vmSet('listening'); }
  else if (VM.state === 'paused') { VM.pre = []; vmSet('listening'); }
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
  if (token === VM.token) vmSet(VM.stream ? 'listening' : 'paused');
}
$('vmReplay').addEventListener('click', vmReplay);
$('vmStop').addEventListener('click', () => { stopKela(); VM.pre = []; vmSet(VM.stream ? 'listening' : 'paused'); });
// Try again: listen again, or reopen the microphone if it never opened.
$('vmRetry').addEventListener('click', () => {
  if (!VM.stream) { closeVoiceMode(); openVoiceMode(); return; }
  VM.pre = []; vmSet('listening');
});
$('talkBtn').addEventListener('click', openVoiceMode);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && VM.state !== 'off') closeVoiceMode(); });
