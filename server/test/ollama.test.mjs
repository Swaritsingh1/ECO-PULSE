import test from 'node:test';
import assert from 'node:assert/strict';
import { askQwen } from '../services/ollamaService.mjs';

test('Qwen replies are obtained from Ollama HTTP chat API, not placeholder text', async () => {
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.OLLAMA_URL;
  process.env.OLLAMA_URL = 'http://127.0.0.1:11434';
  try {
    globalThis.fetch = async (url, config) => {
      assert.equal(url,'http://127.0.0.1:11434/api/chat');
      const body = JSON.parse(config.body);
      assert.equal(body.model,'qwen3:4b');
      assert.equal(body.stream,false);
      assert.equal(body.messages.at(-1).content,'Which appliance is highest?');
      return new Response(JSON.stringify({message:{content:JSON.stringify({in_scope:true,answer:'According to simulated data, AC is highest.'})}}),{status:200});
    };
    const result = await askQwen({message:'Which appliance is highest?',history:[],facts:['AC: 120 kWh'],knowledge:[]});
    assert.equal(result,'According to simulated data, AC is highest.');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.OLLAMA_URL;
    else process.env.OLLAMA_URL = originalUrl;
  }
});


test('Qwen declines unrelated prompts even when they pass the broad prefilter', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({message:{content:JSON.stringify({in_scope:false,answer:'Paris is the capital of France.'})}}),{status:200});
    const result = await askQwen({message:'Tell me about an unrelated topic',history:[],facts:[],knowledge:[]});
    assert.match(result,/anything related to EcoPulse/);
    assert.doesNotMatch(result,/Paris/);
  } finally { globalThis.fetch = originalFetch; }
});
