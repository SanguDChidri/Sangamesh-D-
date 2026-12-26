import { FormEvent, useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, ShieldCheck } from 'lucide-react';
import type { ChatMessage, User } from '../types';
import { api, ApiError } from '../api';

interface ChatPanelProps {
  matchId: string;
  user: User | null;
  messages: ChatMessage[];
  onRequireAuth: () => void;
}

export function ChatPanel({ matchId, user, messages, onRequireAuth }: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setError(null);
    try {
      await api.sendChat(matchId, trimmed);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Could not send message. Please try again.');
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex h-[460px] flex-col rounded-2xl border border-orange-200/90 bg-white shadow-lg shadow-orange-500/8">
      <div className="flex items-center justify-between border-b border-orange-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-orange-500" aria-hidden="true" />
          <h3 className="text-sm font-bold text-slate-900">Live Fan Chat</h3>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-700">
          <ShieldCheck className="h-3 w-3 text-orange-500" aria-hidden="true" />
          AI Moderated
        </span>
      </div>

      <div
        className="flex-1 space-y-2.5 overflow-y-auto bg-orange-50/20 px-4 py-3 custom-scroll"
        role="log"
        aria-live="polite"
        aria-label="Fan chat messages"
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <MessageSquare className="h-7 w-7 text-orange-300" aria-hidden="true" />
            <p className="mt-2 text-xs font-semibold text-slate-700">Be the first to cheer!</p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Max 5 messages per 10 seconds. Keep it respectful.
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const isMe = user && m.userId === user.id;
            return (
              <div
                key={m.id}
                className={`animate-slide-in flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
                  <span className={`font-bold ${isMe ? 'text-orange-600' : 'text-slate-700'}`}>
                    {isMe ? 'You' : m.userName}
                  </span>
                  <time dateTime={m.createdAt}>
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </div>
                <p
                  className={`mt-0.5 max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed shadow-sm ${
                    isMe
                      ? 'rounded-tr-sm bg-gradient-to-br from-orange-500 to-amber-500 text-white'
                      : 'rounded-tl-sm border border-orange-100 bg-white text-slate-800'
                  }`}
                >
                  {m.text}
                </p>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {error && (
        <div
          role="alert"
          className="mx-3 mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex items-center gap-2 border-t border-orange-100 bg-white p-3">
        <label htmlFor="chat-input" className="sr-only">
          Chat message
        </label>
        <input
          id="chat-input"
          type="text"
          maxLength={300}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Cheer your team...' : 'Sign in to join fan chat'}
          className="flex-1 rounded-xl border border-orange-200 bg-orange-50/40 px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
        />
        <button
          type="submit"
          disabled={sending}
          aria-label="Send chat message"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-sm shadow-orange-500/25 transition hover:from-orange-600 hover:to-amber-600 disabled:opacity-50"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
