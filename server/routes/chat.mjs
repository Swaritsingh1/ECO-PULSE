import { Router } from 'express';
import { isInScope, OUT_OF_SCOPE_REPLY } from '../services/topicGuard.mjs';
import { normalizeDemoSnapshot } from '../services/energyContextService.mjs';
import { analyzeEnergy } from '../services/energyAnalysisService.mjs';
import { findKnowledge } from '../knowledge/ecopulseKnowledge.mjs';
import { askQwen } from '../services/ollamaService.mjs';
import { validateGroundedAnswer } from '../services/outputGuard.mjs';

const router = Router();
function cleanHistory(h) {
  if (!Array.isArray(h)) return [];
  return h.slice(-8).filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map(m => ({role:m.role, content:m.content.slice(0,1200)}));
}
router.get('/health', async (_req,res) => {
  let ollama = 'unavailable';
  const model = process.env.OLLAMA_MODEL || 'qwen3:4b';
  try {
    const response = await fetch(`${(process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/,'')}/api/tags`, { signal:AbortSignal.timeout(2500) });
    if (response.ok) {
      const tags = await response.json();
      ollama = (tags.models || []).some(m=>m.name === model || m.model === model) ? 'ready' : 'model_missing';
    }
  } catch { /* Health endpoint is still available when Ollama is offline. */ }
  res.json({status:'ok', dataMode:process.env.DATA_MODE || 'demo', model, ollama});
});
router.post('/chat', async (req,res) => {
  const msg = req.body?.message;
  if (typeof msg !== 'string' || !msg.trim() || msg.length > 2000)
    return res.status(400).json({error:'Enter an EcoPulse-related question (1 to 2000 characters).'});
  const history = cleanHistory(req.body?.history);
  if (!isInScope(msg, history)) return res.json({answer:OUT_OF_SCOPE_REPLY, source:'topic_guard', mode:'demo'});
  if ((process.env.DATA_MODE || 'demo') !== 'demo') return res.status(501).json({error:'Real-data mode requires authenticated server-side data access and is not implemented.'});
  let snapshot;
  try { snapshot = normalizeDemoSnapshot(req.body?.data); }
  catch (err) { return res.status(400).json({error:err.message}); }
  try {
    const { facts } = analyzeEnergy(snapshot, msg, history);
    const previousUser = history.filter(m=>m.role==='user').at(-1)?.content || '';
    const knowledge = findKnowledge(msg + ' ' + previousUser);
    const raw = await askQwen({ message:msg, history, facts, knowledge });
    const answer = validateGroundedAnswer(raw, facts, knowledge, msg);
    return res.json({answer, source:'qwen', mode:'demo'});
  } catch (err) {
    return res.status(err.status || 500).json({error:err.status ? err.message : 'The AI server encountered an error.'});
  }
});
export default router;
