import { SYSTEM_PROMPT, OUT_OF_SCOPE_REPLY } from '../prompts/ecopulseSystemPrompt.mjs';
export class OllamaError extends Error { constructor(message, status = 503) { super(message); this.status = status; } }

export async function askQwen({ message, history, facts, knowledge }) {
  const base = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Number(process.env.OLLAMA_TIMEOUT_MS) || 90000);
  const dataContext = `TRUSTED CALCULATED FACTS (from submitted demo data):\n${facts.join('\n')}\n\nMATCHED ECO-PULSE KNOWLEDGE ENTRIES (educational information, not user's personal data):\n${knowledge.map(k=>`${k.title}: ${k.body}`).join('\n') || 'No matching entry.'}`;
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'system', content: dataContext },
    ...history,
    { role: 'user', content: message },
  ];
  try {
    const response = await fetch(`${base}/api/chat`, {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ model: process.env.OLLAMA_MODEL || 'qwen3:4b', messages,
        stream:false, format:'json', think:false, options:{temperature:0.2, num_predict:600, num_ctx:8192} }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text();
      if (response.status === 404 || /model.*not found/i.test(detail)) throw new OllamaError('Qwen model missing. Run: ollama pull qwen3:4b', 503);
      throw new OllamaError('Ollama is reachable but the model request failed.', 503);
    }
    const payload = await response.json();
    let parsed;
    try { parsed = JSON.parse(payload?.message?.content); } catch { throw new OllamaError('Qwen returned an invalid response. Please retry.', 502); }
    if (!parsed || typeof parsed.in_scope !== 'boolean' || typeof parsed.answer !== 'string')
      throw new OllamaError('Qwen did not return a valid answer. Please retry.', 502);
    if (!parsed.in_scope) return OUT_OF_SCOPE_REPLY;
    if (!parsed.answer.trim() || parsed.answer.length > 5000)
      throw new OllamaError('Qwen did not return a valid answer. Please retry.', 502);
    return parsed.answer.trim();
  } catch (err) {
    if (err instanceof OllamaError) throw err;
    if (err.name === 'AbortError') throw new OllamaError('Qwen took too long to respond. Try again.', 504);
    throw new OllamaError('Cannot reach local Ollama. Start it and confirm the model is installed.', 503);
  } finally { clearTimeout(timeout); }
}
