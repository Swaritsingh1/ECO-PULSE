import { OllamaError } from './ollamaService.mjs';

// Conservatively reject energy/cost assertions with unsupported numeric figures.
// Complements, but cannot fully replace, a fact-checking system.
function readNumbers(text) {
  const result = [];
  const patterns = [
    { unit:'money', re:/(?:₹|\bINR\s*|\bRs\.?\s*|\bUSD\s*|\bEUR\s*|\bGBP\s*)\s*(-?\d[\d,]*(?:\.\d+)?)/gi },
    { unit:'energy', re:/(-?\d[\d,]*(?:\.\d+)?)\s*(?:kWh|kilowatt[- ]?hours?|units?\b)/gi },
    { unit:'power', re:/(-?\d[\d,]*(?:\.\d+)?)\s*(?:W\b|watts?\b)/gi },
    { unit:'voltage', re:/(-?\d[\d,]*(?:\.\d+)?)\s*(?:V\b|volts?\b)/gi },
    { unit:'current', re:/(-?\d[\d,]*(?:\.\d+)?)\s*(?:A\b|amperes?\b)/gi },
    { unit:'percent', re:/(-?\d[\d,]*(?:\.\d+)?)\s*%/gi },
  ];
  for (const p of patterns) for (const m of text.matchAll(p.re)) {
    const number = Number(m[1].replaceAll(',',''));
    if (Number.isFinite(number)) result.push({unit:p.unit, number});
  }
  return result;
}
// Technical/project-explanation answers may need standard educational figures
// (e.g. an ESP32 GPIO voltage) that are not household meter readings.
// Do not mistake these general engineering facts for fabricated consumption data.
const PROJECT_TECHNICAL = /\b(?:esp32|gpio|sensor|iot|voltmeter|ammeter|firmware|wiring|electronics|react|typescript|vite|tailwind|node\.?js|express|api|backend|frontend|database|mongodb|ollama|qwen|model|training|dataset|implementation|installation|install|deploy|deployment|code|programming|debug|integration|architecture|configure|setup|hardware|css|ui|ux)\b/i;
const PERSONAL_METER_DATA = /\b(?:my|our)\b.{0,90}\b(?:consumption|usage|bill|readings?|energy|electricity|power\s+draw|budget|cost|kwh|watts?|voltage|current|amperage|units?)\b|\b(?:today|yesterday|this\s+week|this\s+month|last\s+(?:week|month|\d+\s+days))\b.{0,70}\b(?:consumption|usage|bill|readings?|energy|electricity|cost|kwh|watts?|voltage|current|units?)\b/i;
export function validateGroundedAnswer(answer, facts, knowledge, userMessage) {
  if (PROJECT_TECHNICAL.test(userMessage) && !PERSONAL_METER_DATA.test(userMessage)) return answer;
  const allowed = readNumbers([...facts, ...knowledge.map(k=>k.body), userMessage].join('\n'));
  for (const claim of readNumbers(answer)) {
    if (!allowed.some(v=> v.unit === claim.unit && Math.abs(v.number - claim.number) <= Math.max(0.055,Math.abs(v.number)*0.005))) {
      throw new OllamaError('Qwen generated a number not supported by EcoPulse data. Please rephrase your question.', 422);
    }
  }
  return answer;
}
