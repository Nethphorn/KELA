// Model adapters for the tutor. Two ways to reach Gemma, chosen with TUTOR_BACKEND:
//
//   gemini-api         Gemma hosted behind the Gemini API (same GEMINI_API_KEY as the rest of KELA).
//                      GEMMA_MODEL=<hosted gemma model id>
//   openai-compatible  Any server that speaks /chat/completions: Ollama (http://127.0.0.1:11434/v1),
//                      vLLM, llama.cpp server, LM Studio - this is how you serve YOUR fine-tuned Gemma.
//                      GEMMA_BASE_URL, GEMMA_MODEL, optional GEMMA_API_KEY
//   none               No model: the tutor answers from the curated curriculum text only.
//
// Hybrid: TUTOR_FALLBACK=gemini adds Gemini (TUTOR_FALLBACK_MODEL, default gemini-2.5-flash) behind your Gemma.
// It only runs when Gemma's reply fails the quality gate (lib/reply-check.js) and gets the same RAG prompt.
//
// Gemma models do not accept a separate system instruction on the Gemini API, so the system prompt is
// folded into the first user turn there.
const TIMEOUT_MS = 30_000;

export class LlmError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

async function postJson(url, body, headers = {}) {
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (cause) {
    throw new LlmError(cause?.name === 'TimeoutError' ? 'The tutor model timed out' : 'Could not reach the tutor model', cause?.name === 'TimeoutError' ? 504 : 503);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new LlmError(`Tutor model request failed (${res.status}): ${data.error?.message || data.error || 'unknown error'}`, res.status >= 500 ? 502 : res.status);
  return data;
}

export function foldSystemIntoUser(messages) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  const rest = messages.filter((m) => m.role !== 'system');
  if (!system) return rest;
  const firstUser = rest.findIndex((m) => m.role === 'user');
  if (firstUser === -1) return [{ role: 'user', content: system }, ...rest];
  return rest.map((m, i) => (i === firstUser ? { ...m, content: `${system}\n\n${m.content}` } : m));
}

// Gemini models think by default, which eats the small reply budget; Gemma models have no thinking setting.
const thinkingOff = (model) => (model.startsWith('gemini-3') ? { thinkingConfig: { thinkingLevel: 'minimal' } }
  : model.startsWith('gemini-') ? { thinkingConfig: { thinkingBudget: 0 } } : {});

/** The optional second model in the tutor chain, or null. */
export function createFallbackLlm(env = process.env) {
  if ((env.TUTOR_FALLBACK || '').toLowerCase() !== 'gemini' || !env.GEMINI_API_KEY) return null;
  return createLlm({ ...env, TUTOR_BACKEND: 'gemini-api', GEMMA_MODEL: env.TUTOR_FALLBACK_MODEL || 'gemini-2.5-flash' });
}

export function createLlm(env = process.env, { fetchImpl } = {}) {
  const backend = (env.TUTOR_BACKEND || (env.GEMMA_BASE_URL ? 'openai-compatible' : env.GEMINI_API_KEY && env.GEMMA_MODEL ? 'gemini-api' : 'none')).toLowerCase();
  const model = env.GEMMA_MODEL || '';
  const maxTokens = Number(env.TUTOR_MAX_TOKENS || 200);
  const temperature = Number(env.TUTOR_TEMPERATURE ?? 0.4);

  if (backend === 'openai-compatible') {
    if (!env.GEMMA_BASE_URL || !model) throw new Error('TUTOR_BACKEND=openai-compatible needs GEMMA_BASE_URL and GEMMA_MODEL');
    const base = env.GEMMA_BASE_URL.replace(/\/+$/, '');
    return {
      name: `openai-compatible:${model}`,
      async generate(messages, { maxTokens: limit = maxTokens } = {}) {
        const data = await postJson(`${base}/chat/completions`,
          { model, messages, max_tokens: limit, temperature, stream: false },
          env.GEMMA_API_KEY ? { Authorization: `Bearer ${env.GEMMA_API_KEY}` } : {});
        const text = data.choices?.[0]?.message?.content;
        if (typeof text !== 'string' || !text.trim()) throw new LlmError('The tutor model returned no text');
        return text.trim();
      },
      // Token stream (text pieces as Gemma writes them), so a voice reply can start after its first sentence.
      // Breaking out of the loop aborts the request, which stops generation on the model server.
      async *stream(messages, { maxTokens: limit = maxTokens } = {}) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
        let res;
        try {
          res = await fetch(`${base}/chat/completions`, {
            method: 'POST', signal: ctrl.signal,
            headers: { 'Content-Type': 'application/json', ...(env.GEMMA_API_KEY ? { Authorization: `Bearer ${env.GEMMA_API_KEY}` } : {}) },
            body: JSON.stringify({ model, messages, max_tokens: limit, temperature, stream: true }),
          });
        } catch (cause) {
          clearTimeout(timer);
          throw new LlmError('Could not reach the tutor model', 503);
        }
        if (!res.ok) { clearTimeout(timer); throw new LlmError(`Tutor model request failed (${res.status})`, 502); }
        const decoder = new TextDecoder();
        let buf = '';
        try {
          for await (const chunk of res.body) {
            buf += decoder.decode(chunk, { stream: true });
            let nl;
            while ((nl = buf.indexOf('\n')) >= 0) {
              const line = buf.slice(0, nl).trim();
              buf = buf.slice(nl + 1);
              if (!line.startsWith('data:')) continue;
              const payload = line.slice(5).trim();
              if (payload === '[DONE]') return;
              let piece;
              try { piece = JSON.parse(payload).choices?.[0]?.delta?.content; } catch { continue; }
              if (piece) yield piece;
            }
          }
        } catch (cause) {
          if (cause?.name === 'AbortError') throw new LlmError('The tutor model timed out', 504);
          throw cause;
        } finally {
          clearTimeout(timer);
          ctrl.abort();
        }
      },
    };
  }

  if (backend === 'gemini-api') {
    if (!env.GEMINI_API_KEY || !model) throw new Error('TUTOR_BACKEND=gemini-api needs GEMINI_API_KEY and GEMMA_MODEL');
    return {
      name: `gemini-api:${model}`,
      async generate(messages, { maxTokens: limit = maxTokens } = {}) {
        const contents = foldSystemIntoUser(messages).map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
        const data = await postJson(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          { contents, generationConfig: { maxOutputTokens: limit, temperature, ...thinkingOff(model) } },
          { 'x-goog-api-key': env.GEMINI_API_KEY });
        const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
        if (!text) throw new LlmError('The tutor model returned no text');
        return text;
      },
    };
  }

  return null; // 'none'
}
