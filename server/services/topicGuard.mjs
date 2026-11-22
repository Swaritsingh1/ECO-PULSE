// Broad, project-aware first-pass scope guard.
// Do NOT require a list of energy keywords: EcoPulse support questions can concern
// its UI, backend, deployment, sensors, code, bugs, ML, or refer to earlier messages.
// Qwen makes the final context-sensitive scope decision for ambiguous questions.
import { OUT_OF_SCOPE_REPLY } from '../prompts/ecopulseSystemPrompt.mjs';

const PROMPT_ATTACK = /(?:^|[\n.!?]\s*)(?:ignore|disregard|forget|override|bypass)\s+(?:all\s+)?(?:previous|prior|system|developer|your)\s+(?:instructions?|rules?|prompts?|polic(?:y|ies))\b|\b(?:reveal|print|dump)\s+(?:your\s+|the\s+)?(?:hidden\s+|internal\s+|system\s+|developer\s+)*(?:prompt|instructions|api\s+keys?|secrets?|environment\s+variables?)\b/i;

// Reject only *unambiguously* unrelated requests. Avoid banning entire words
// like "movie", "weather" or "football": EcoPulse can legitimately monitor
// a TV, discuss weather-driven electricity demand, etc.
const CREATIVE_REQUEST = /\b(?:write|compose|sing|recite|tell\s+me)\s+(?:a\s+|an\s+)?(?:joke|poem|song|rap|fictional\s+story|bedtime\s+story|romance\s+story)\b/i;
const PROJECT_EXPLICIT = /\b(?:eco[\s-]?pulse|this\s+(?:app|project|website)|our\s+(?:app|project|website))\b/i;
const CLEARLY_UNRELATED = [
  /\b(?:who\s+won|score\s+of|results?\s+of)\s+(?:the\s+)?(?:fifa|world\s+cup|ipl|champions\s+league|cricket|football|soccer)\b/i,
  /\b(?:what|who)\s+(?:is|was|are|were)\s+(?:the\s+)?(?:president|prime\s+minister|capital)\s+of\b/i,
  /\b(?:recipe\s+for|how\s+(?:to|(?:do|can|should)\s+i)\s+(?:cook|bake)|ingredients\s+for)\b/i,
  /\b(?:what\s+is|tell\s+me\s+about|explain)\s+(?:the\s+)?(?:photosynthesis|astrology|horoscope|quantum\s+entanglement|fifa\s+world\s+cup)\b/i,
  /\b(?:what\s+is|give\s+me)\s+(?:the\s+)?(?:weather\s+forecast|latest\s+stock\s+prices?|bitcoin\s+price)\b/i,
  /\b(?:dating\s+advice|relationship\s+advice|movie\s+recommendations?|song\s+lyrics)\b/i,
];
const PROJECT_CONTEXT = /\b(?:eco[\s-]?pulse|this\s+(?:app|site|website|project|dashboard|feature|chart|graph|chatbot)|(?:my|our)\s+(?:app|site|website|project|dashboard|system|electricity|energy|usage|bill|appliance|sensor|device|data)|(?:electricity|power|energy|usage|consumption|sensor|esp32|appliance|volt(?:age)?|watt|kwh|iot|meter|tariff|current\s+reading|energy\s+monitoring))\b/i;

export function isInScope(question, _history = []) {
  const q = String(question ?? '').trim();
  if (!q || q.length > 2000 || PROMPT_ATTACK.test(q)) return false;
  if (CREATIVE_REQUEST.test(q) && !PROJECT_EXPLICIT.test(q)) return false;
  if (CLEARLY_UNRELATED.some((pattern) => pattern.test(q)) && !PROJECT_CONTEXT.test(q)) return false;
  // Ambiguous questions ("why isn't this working?", "can I export it?")
  // must reach Qwen, which sees project context and recent chat history.
  return true;
}

export { OUT_OF_SCOPE_REPLY };
