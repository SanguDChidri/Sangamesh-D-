import { useState } from 'react';
import { Award, CheckCircle2, Lock, Target, Trophy } from 'lucide-react';
import type {
  LeaderboardEntry,
  MatchSnapshot,
  PredictionBucket,
  PredictionRecord,
  User,
} from '../types';
import { api, ApiError } from '../api';

interface PredictionsPanelProps {
  match: MatchSnapshot;
  user: User | null;
  myPredictions: PredictionRecord[];
  leaderboard: LeaderboardEntry[];
  onRequireAuth: () => void;
  onPredictionSubmitted: (pred: PredictionRecord) => void;
}

const BUCKET_OPTIONS: { value: PredictionBucket; label: string; desc: string }[] = [
  { value: '0-5', label: '0–5', desc: 'Tight over' },
  { value: '6-10', label: '6–10', desc: 'Balanced' },
  { value: '11+', label: '11+', desc: 'Big over' },
];

export function PredictionsPanel({
  match,
  user,
  myPredictions,
  leaderboard,
  onRequireAuth,
  onPredictionSubmitted,
}: PredictionsPanelProps) {
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const nextOver = match.scoreboard.nextPredictableOver;
  const alreadyPredictedNext =
    nextOver != null &&
    myPredictions.some(
      (p) => p.cycle === match.cycle && p.innings === match.innings && p.over === nextOver
    );

  async function handlePredict() {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (nextOver == null) return;

    setSubmitting(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await api.submitPrediction(match.id, match.innings, nextOver, selectedBucket);
      onPredictionSubmitted(res.prediction);
      setSuccess(`Locked in "${selectedBucket}" for Inn ${match.innings}, Over ${nextOver}!`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to submit prediction');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-orange-200/90 bg-white p-4 shadow-lg shadow-orange-500/8">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-orange-500" aria-hidden="true" />
            <h3 className="text-sm font-bold text-slate-900">Predict Next Over</h3>
          </div>
          {nextOver != null ? (
            <span className="rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 font-mono text-[11px] font-bold text-orange-700 tabular-nums">
              Inn {match.innings} • Over {nextOver}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Final over underway
            </span>
          )}
        </div>

        <p className="mt-1.5 text-xs text-slate-600">
          Pick the total runs bucket before Over {nextOver ?? match.oversLimit} begins. Exact hit:{' '}
          <strong className="text-orange-600">10 pts</strong> • Adjacent:{' '}
          <strong className="text-amber-600">3 pts</strong>.
        </p>

        {nextOver != null && (
          <>
            <div
              role="radiogroup"
              aria-label="Run bucket prediction"
              className="mt-3 grid grid-cols-3 gap-2"
            >
              {BUCKET_OPTIONS.map((opt) => {
                const active = selectedBucket === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={alreadyPredictedNext || submitting}
                    onClick={() => setSelectedBucket(opt.value)}
                    className={`rounded-xl border px-2 py-2.5 text-center transition focus:outline-none focus:ring-2 focus:ring-orange-400 ${
                      active
                        ? 'border-orange-500 bg-gradient-to-br from-orange-50 to-amber-50 text-orange-900 shadow-sm shadow-orange-500/15'
                        : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-orange-300'
                    } disabled:opacity-50`}
                  >
                    <div className="font-mono text-base font-extrabold tabular-nums">{opt.label}</div>
                    <div className="text-[10px] font-medium text-slate-500">{opt.desc}</div>
                  </button>
                );
              })}
            </div>

            {error && (
              <p role="alert" className="mt-2.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </p>
            )}
            {success && (
              <p role="status" className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {success}
              </p>
            )}

            <button
              type="button"
              disabled={alreadyPredictedNext || submitting}
              onClick={handlePredict}
              className="mt-3 w-full rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 px-4 py-2.5 text-sm font-bold text-white shadow-md shadow-orange-500/25 transition hover:from-orange-600 hover:to-amber-600 focus:outline-none focus:ring-2 focus:ring-orange-400 disabled:cursor-not-allowed disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-500 disabled:shadow-none"
            >
              {!user
                ? 'Sign in to predict'
                : alreadyPredictedNext
                  ? `Predicted for Over ${nextOver}`
                  : submitting
                    ? 'Locking prediction...'
                    : `Lock "${selectedBucket}" for Over ${nextOver}`}
            </button>
          </>
        )}
      </div>

      {user && myPredictions.length > 0 && (
        <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm shadow-orange-500/5">
          <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600">
            <Award className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
            Your Predictions
          </h4>
          <div className="mt-2.5 space-y-1.5">
            {myPredictions.slice(0, 6).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-xl border border-orange-100/80 bg-orange-50/40 px-3 py-2 text-xs"
              >
                <span className="font-mono text-slate-700 tabular-nums">
                  Inn {p.innings} • Ov {p.over} →{' '}
                  <strong className="text-slate-900">{p.bucket}</strong>
                </span>
                {p.status === 'scored' ? (
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      p.points === 10
                        ? 'text-emerald-600'
                        : p.points === 3
                          ? 'text-orange-600'
                          : 'text-slate-400'
                    }`}
                  >
                    {p.actualRuns} runs (+{p.points})
                  </span>
                ) : (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                    Pending
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-orange-100 bg-white p-4 shadow-sm shadow-orange-500/5">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-orange-500" aria-hidden="true" />
          <h3 className="text-sm font-bold text-slate-900">Live Leaderboard</h3>
        </div>

        {leaderboard.length === 0 ? (
          <p className="mt-3 py-4 text-center text-xs text-slate-500">
            No predictions yet. Be the first fan on the board!
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-orange-100">
            {leaderboard.slice(0, 10).map((entry) => {
              const isMe = user && entry.userId === user.id;
              return (
                <li
                  key={entry.userId}
                  className={`flex items-center justify-between py-2.5 text-xs ${
                    isMe ? 'text-orange-700' : 'text-slate-700'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold tabular-nums ${
                        entry.rank === 1
                          ? 'bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-sm'
                          : entry.rank === 2
                            ? 'bg-orange-100 text-orange-800'
                            : entry.rank === 3
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {entry.rank}
                    </span>
                    <div className="truncate">
                      <span className="font-bold">{entry.name}</span>
                      {isMe && <span className="ml-1 text-[10px] font-semibold text-orange-500">(you)</span>}
                      <div className="text-[10px] text-slate-500 tabular-nums">
                        {entry.exactHits} exact • {entry.closeHits} close
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-sm font-extrabold tabular-nums">
                    {entry.points} <span className="text-[10px] font-medium text-slate-400">pts</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
