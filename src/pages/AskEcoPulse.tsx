import { useEffect, useRef, useState } from 'react';
import { AlertCircle, MessageCircle, Sparkles, Bot, Send, User, Loader2 } from 'lucide-react';
import { PageHeader } from '../components/shared';
import { DemoBadge } from '../components/common';
import { energyService } from '../services/MockEnergyService';
import { buildAiDemoSnapshot } from '../services/aiDemoContext';
import type { ChatMessage } from '../lib/models';
import { cn } from '../lib/utils';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';

const SUGGESTED = [
  'What features does EcoPulse offer?',
  'Why is my electricity usage higher this week?',
  'How can I connect ESP32 readings?',
  'How does this chatbot access my data?',
  'Why might a chart show missing readings?',
  'How can I reduce my electricity bill?',
];
const LEGACY_PLACEHOLDER = 'Ask EcoPulse AI is not connected yet.';
const apiBase = (import.meta.env.VITE_AI_API_BASE || '').replace(/\/$/, '');

export default function AskEcoPulse() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [ollamaStatus, setOllamaStatus] = useState<string>('checking');
  const sendingRef = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    energyService.getChatHistory().then(all => {
      if (active) setMessages(all.filter(m => !m.text.startsWith(LEGACY_PLACEHOLDER)));
    });
    fetch(`${apiBase}/api/ai/health`)
      .then(async r => {
        const health: {ollama?:string} = r.ok ? await r.json() : {};
        if (active) { setBackendOnline(r.ok); setOllamaStatus(health.ollama || 'unavailable'); }
      })
      .catch(() => { if (active) { setBackendOnline(false); setOllamaStatus('unavailable'); } });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading, error]);

  const send = async (text: string) => {
    const t = text.trim();
    if (!t || sendingRef.current) return;
    sendingRef.current = true;
    setLoading(true);
    setError('');
    setInput('');
    const userMessage: ChatMessage = {id:'pending',role:'user',text:t,at:new Date().toISOString()};
    setMessages(previous => [...previous.filter(m => m.id !== 'pending'), userMessage]);
    try {
      const previous = (await energyService.getChatHistory()).filter(m=>!m.text.startsWith(LEGACY_PLACEHOLDER));
      const data = await buildAiDemoSnapshot(t, previous);
      const history = previous.slice(-8).map(m=>({role:m.role, content:m.text}));
      const controller = new AbortController();
      const timeout = window.setTimeout(()=>controller.abort(), 115000);
      let response: Response;
      try {
        response = await fetch(`${apiBase}/api/ai/chat`, {
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({message:t, history, data}),signal:controller.signal,
        });
      } finally { window.clearTimeout(timeout); }
      const payload: {answer?:string;error?:string;source?:string} = await response.json();
      if (!response.ok || !payload.answer) throw new Error(payload.error || 'AI response was unavailable.');
      await energyService.addChatMessage({role:'user',text:t});
      await energyService.addChatMessage({role:'assistant',text:payload.answer});
      setMessages((await energyService.getChatHistory()).filter(m=>!m.text.startsWith(LEGACY_PLACEHOLDER)));
      setBackendOnline(true);
    } catch (err) {
      setMessages((await energyService.getChatHistory()).filter(m=>!m.text.startsWith(LEGACY_PLACEHOLDER)));
      setInput(t); // Message was not persisted, so the user can retry.
      if (err instanceof TypeError) {
        setBackendOnline(false);
        setError('Cannot reach the EcoPulse AI backend. Start the Express server locally and try again.');
      } else if (err instanceof Error && err.name === 'AbortError') {
        setError('The AI request timed out. Ensure Ollama is running, then retry.');
      } else {
        setError(err instanceof Error ? err.message : 'Could not get an AI response.');
      }
    } finally {
      sendingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <div className="flex h-[calc(100vh-9rem)] flex-col">
      <PageHeader
        title="Ask EcoPulse"
        description="Ask about any part of EcoPulse: its features, data, hardware, technology, and energy monitoring."
        right={<DemoBadge />}
      />
      <div className={cn(
        'mb-3 flex items-start gap-2.5 rounded-lg border p-3.5 text-[13px] leading-relaxed',
        backendOnline === false || ollamaStatus === 'unavailable' || ollamaStatus === 'model_missing' ? 'border-amber2-200 bg-amber2-50 text-amber2-900' : 'border-forest-200 bg-forest-50 text-forest-900',
      )}>
        <Bot className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          <strong>{backendOnline === false ? 'Local AI backend offline.' : ollamaStatus === 'model_missing' ? 'Qwen model not downloaded.' : ollamaStatus === 'unavailable' ? 'Ollama is offline.' : 'EcoPulse AI, demo mode.'}</strong>{' '}
          {backendOnline === false
            ? 'Start the Express backend locally. Bolt cloud preview cannot reach your laptop localhost.'
            : ollamaStatus === 'model_missing' ? 'Download qwen3:4b with Ollama, then reload this page.'
            : ollamaStatus === 'unavailable' ? 'Start the Ollama service locally, then reload this page.'
            : 'Answers use simulated energy records, not real ESP32 sensor measurements.'}
        </p>
      </div>
      <div className="flex min-h-0 flex-1 flex-col rounded-lg border bg-card shadow-card">
        <div className="flex-1 space-y-4 overflow-y-auto p-4" role="log" aria-live="polite" aria-label="EcoPulse conversation">
          {messages.length === 0 && (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-forest-100 text-forest-700">
                <MessageCircle className="h-6 w-6" />
              </div>
              <h3 className="text-sm font-semibold">Ask anything about EcoPulse</h3>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
                Start with one of the suggested questions below, or type your own.
              </p>
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={cn('flex items-start gap-2.5',m.role==='user' && 'flex-row-reverse')}>
              <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
                m.role==='user'?'bg-forest-100 text-forest-800':'bg-forest-700 text-white')}>
                {m.role==='user'?<User className="h-3.5 w-3.5"/>:<Sparkles className="h-3.5 w-3.5"/>}
              </span>
              <div className={cn('max-w-[85%] whitespace-pre-wrap rounded-lg px-3.5 py-2.5 text-[13px] leading-relaxed md:max-w-[75%]',
                m.role==='user'?'bg-forest-700 text-white':'border bg-muted/50 text-foreground')}>{m.text}</div>
            </div>
          ))}
          {loading && <div className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
            <Loader2 className="h-4 w-4 animate-spin" /> EcoPulse AI is thinking…
          </div>}
          {error && <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800" role="alert">
            <AlertCircle className="h-4 w-4 shrink-0" /> {error} Your message is ready to retry.
          </div>}
          <div ref={bottomRef}/>
        </div>
        <div className="border-t p-3">
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {SUGGESTED.map(s=><button key={s} type="button" disabled={loading} onClick={()=>void send(s)}
              className="rounded-full border px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-forest-400 hover:text-forest-800 disabled:opacity-50">{s}</button>)}
          </div>
          <form className="flex gap-2" onSubmit={e=>{e.preventDefault();void send(input);}}>
            <Input value={input} maxLength={2000} disabled={loading} onChange={e=>setInput(e.target.value)}
              placeholder="Ask about EcoPulse, its features, data, or setup…" aria-label="Question for EcoPulse AI" />
            <Button type="submit" size="icon" disabled={loading || !input.trim()} aria-label="Send message">
              {loading?<Loader2 className="h-4 w-4 animate-spin"/>:<Send className="h-4 w-4"/>}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
