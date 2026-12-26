import { FormEvent, useState } from 'react';
import { Bot, Mic, MicOff, Send, Sparkles } from 'lucide-react';
import { api, ApiError } from '../api';

interface AskMatchPanelProps {
  matchId: string;
}

interface QAItem {
  id: number;
  question: string;
  answer: string;
  source: string;
}

const QUICK_QUESTIONS = [
  'Who is the top scorer?',
  'Who is the top wicket-taker?',
  'What is the current run rate?',
  'How many sixes and fours?',
  'What happened on the last ball?',
];

export function AskMatchPanel({ matchId }: AskMatchPanelProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<QAItem[]>([]);

  async function ask(qText: string) {
    const clean = qText.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.askMatch(matchId, clean);
      setHistory((prev) => [
        { id: Date.now(), question: clean, answer: res.answer, source: res.source },
        ...prev,
      ]);
      setQuestion('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to answer right now.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    ask(question);
  }

  function toggleVoice() {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: { [k: number]: { [k: number]: { transcript: string } } } }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: { [k: number]: { [k: number]: { transcript: string } } } }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setError('Voice input is not supported in this browser.');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      setListening(true);
      rec.onresult = (e) => {
        const transcript = e.results?.[0]?.[0]?.transcript || '';
        setQuestion(transcript);
        setListening(false);
        if (transcript) ask(transcript);
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      rec.start();
    } catch {
      setListening(false);
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-orange-200/90 bg-white p-4 shadow-lg shadow-orange-500/8">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-orange-500" aria-hidden="true" />
          <h3 className="text-sm font-bold text-slate-900">Ask the Match</h3>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-700">
          <Sparkles className="h-3 w-3 text-orange-500" aria-hidden="true" />
          Grounded Data
        </span>
      </div>

      <p className="text-xs text-slate-600">
        Answers strictly from stored match data — never invents numbers.
      </p>

      <div className="flex flex-wrap gap-1.5">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => ask(q)}
            className="rounded-full border border-orange-200 bg-orange-50/70 px-2.5 py-1 text-[11px] font-medium text-orange-800 transition hover:border-orange-400 hover:bg-orange-100 disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="e.g. Who is the top scorer?"
          className="flex-1 rounded-xl border border-orange-200 bg-orange-50/40 px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
        />
        <button
          type="button"
          onClick={toggleVoice}
          aria-label={listening ? 'Stop voice input' : 'Ask using voice'}
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
            listening
              ? 'border-red-400 bg-red-50 text-red-600 animate-pulse'
              : 'border-orange-200 bg-orange-50 text-orange-600 hover:border-orange-400 hover:bg-orange-100'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <button
          type="submit"
          disabled={loading}
          aria-label="Submit question"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm shadow-orange-500/25 transition hover:from-orange-600 hover:to-amber-600 disabled:opacity-50"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>

      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      )}

      <div className="max-h-72 space-y-2.5 overflow-y-auto custom-scroll" aria-live="polite">
        {loading && (
          <div className="h-14 animate-pulse rounded-xl border border-orange-100 bg-orange-50/60" />
        )}
        {history.length === 0 && !loading ? (
          <p className="py-4 text-center text-xs text-slate-500">
            Tap a question above or ask anything about the live match!
          </p>
        ) : (
          history.map((item) => (
            <div
              key={item.id}
              className="animate-slide-in space-y-1 rounded-xl border border-orange-100 bg-orange-50/40 p-3"
            >
              <p className="text-[11px] font-bold text-orange-700">Q: {item.question}</p>
              <p className="text-xs leading-relaxed text-slate-700">{item.answer}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
