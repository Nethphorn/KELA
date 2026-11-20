import express from 'express';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
const port = Number(process.env.PORT || 8000);
const root = path.dirname(fileURLToPath(import.meta.url));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

app.use(express.json({ limit: '1mb' }));

async function generateContent(model, body) {
  if (!process.env.GEMINI_API_KEY) {
    const error = new Error('Set GEMINI_API_KEY in .env to enable Gemini voice features');
    error.status = 503;
    throw error;
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error?.message || 'Gemini request failed');
    error.status = response.status;
    throw error;
  }
  return result;
}

function pcmToWav(pcm, mimeType) {
  const sampleRate = Number(mimeType.match(/rate=(\d+)/i)?.[1] || 24000);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

app.post('/api/tts', async (req, res, next) => {
  try {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 2000) return res.status(400).json({ error: 'Text must be 1–2000 characters' });

    const result = await generateContent(process.env.GEMINI_TTS_MODEL || 'gemini-3.1-flash-tts-preview', {
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: process.env.GEMINI_TTS_VOICE || 'Kore' },
          },
        },
      },
    });
    const audioPart = result.candidates?.[0]?.content?.parts?.find((part) => part.inlineData?.data);
    if (!audioPart) return res.status(502).json({ error: 'Gemini returned no audio' });
    const mimeType = audioPart.inlineData.mimeType || 'audio/L16;rate=24000';
    const audio = Buffer.from(audioPart.inlineData.data, 'base64');
    if (mimeType.toLowerCase().startsWith('audio/l16')) {
      res.type('wav').send(pcmToWav(audio, mimeType));
    } else {
      res.type(mimeType).send(audio);
    }
  } catch (error) {
    next(error);
  }
});

app.post('/api/transcribe', upload.single('audio'), async (req, res, next) => {
  try {
    if (!req.file || !req.file.mimetype.startsWith('audio/')) {
      return res.status(400).json({ error: 'Record an audio answer first' });
    }
    let options;
    try {
      options = JSON.parse(req.body.options);
    } catch {
      return res.status(400).json({ error: 'Answer options are missing or invalid' });
    }
    if (!Array.isArray(options) || options.length < 2 || options.length > 8 || options.some((option) => typeof option !== 'string')) {
      return res.status(400).json({ error: 'Answer options are invalid' });
    }

    const prompt = [
      'Listen to the audio and transcribe the learner’s answer, preserving the language they spoke.',
      'Match what they said to one of the answer options below. Do not solve the question or choose an answer they did not say.',
      'Return only JSON with keys "transcript" (string) and "optionIndex" (zero-based integer, or null if unclear).',
      `Options: ${JSON.stringify(options)}`,
    ].join('\n');
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ error: 'Set GEMINI_API_KEY in .env to enable Gemini voice features' });
    }
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const interaction = await ai.interactions.create({
      model: process.env.GEMINI_ASR_MODEL || 'gemini-3.8-flash',
      input: [
        { type: 'text', text: prompt },
        {
          type: 'audio',
          data: req.file.buffer.toString('base64'),
          mime_type: req.file.mimetype.split(';')[0],
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            transcript: { type: 'string' },
            optionIndex: { type: 'integer', nullable: true },
          },
          required: ['transcript', 'optionIndex'],
        },
      },
      store: false,
    });
    const text = interaction.output_text?.trim();
    if (!text) return res.status(502).json({ error: 'Gemini returned no transcription' });
    const parsed = JSON.parse(text);
    const optionIndex = Number.isInteger(parsed.optionIndex) && parsed.optionIndex >= 0 && parsed.optionIndex < options.length
      ? parsed.optionIndex
      : null;
    res.json({ transcript: String(parsed.transcript || ''), optionIndex });
  } catch (error) {
    next(error);
  }
});

app.use(express.static(root, { dotfiles: 'deny', index: 'index.html' }));

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.status || (error instanceof multer.MulterError ? 400 : 500);
  res.status(status).json({ error: status >= 500 ? error.message || 'Server error' : error.message });
});

app.listen(port, '127.0.0.1', () => {
  console.log(`KELA server listening at http://localhost:${port}`);
});