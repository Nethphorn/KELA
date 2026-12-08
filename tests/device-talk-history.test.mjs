// Board "Talk with KELA" keeps a short conversation per board, like the web voice mode's history.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createDeviceRouter } from '../lib/device.js';

const KEY = 'test-key';
const STUDENT = /^esp32-[0-9A-F]{12}$/;

async function startBoardApi(talk) {
  const app = express();
  app.use('/api/device', createDeviceRouter({
    curriculum: {}, tutor: {}, speech: {}, record: () => null, talk,
    validStudent: (id) => (typeof id === 'string' && STUDENT.test(id) ? id : null), deviceKey: KEY,
  }));
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}
const pcm = Buffer.alloc(16000 * 2); // 1 s of silence, raw s16le
const say = (base, student) => fetch(`${base}/api/device/talk`, {
  method: 'POST', body: pcm,
  headers: { 'X-Device-Key': KEY, 'Content-Type': 'application/octet-stream', 'X-Sample-Rate': '16000', ...(student ? { 'X-Student-Id': student } : {}) },
}).then((r) => r.json());

test('the second turn gets the first turn as history; another board does not', async () => {
  const seen = [];
  let n = 0;
  const talk = async ({ history }) => { seen.push(history.map((h) => `${h.role}:${h.text}`)); n++; return { transcript: `q${n}`, reply: `a${n}` }; };
  const { server, base } = await startBoardApi(talk);
  try {
    assert.equal((await say(base, 'esp32-AAAAAAAAAAAA')).say, 'a1');
    await say(base, 'esp32-AAAAAAAAAAAA');
    await say(base, 'esp32-BBBBBBBBBBBB');
    assert.deepEqual(seen[0], []);
    assert.deepEqual(seen[1], ['user:q1', 'model:a1']);
    assert.deepEqual(seen[2], [], 'a different board starts its own conversation');
  } finally { server.close(); }
});

test('a "say it again" turn is not added to the history, and history is capped', async () => {
  const seen = [];
  let n = 0;
  const talk = async ({ history }) => {
    seen.push(history.length); n++;
    return n === 2 ? { transcript: '', reply: 'again', needs_repeat: true } : { transcript: `q${n}`, reply: `a${n}` };
  };
  const { server, base } = await startBoardApi(talk);
  try {
    const r2 = [];
    for (let i = 0; i < 7; i++) r2.push(await say(base, 'esp32-CCCCCCCCCCCC'));
    assert.equal(r2[1].needs_repeat, true);
    assert.equal(seen[2], 2, 'the repeat turn added nothing');
    assert.ok(Math.max(...seen) <= 6, `history capped at 3 turns, saw ${Math.max(...seen)}`);
  } finally { server.close(); }
});
