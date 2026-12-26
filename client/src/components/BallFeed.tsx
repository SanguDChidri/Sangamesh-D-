import { useMemo, useState } from 'react';
import { Flame, Radio, Sparkles } from 'lucide-react';
import type { BallEvent } from '../types';

interface BallFeedProps {
  balls: BallEvent[];
  loading: boolean;
}

type HighlightFilter = 'all' | 'boundaries' | 'wickets';

function ballBadge(ball: BallEvent) {
  if (ball.isWicket) {
    return { label: 'W', cls: 'bg-red-500 text-white border-red-600 shadow-sm shadow-red-500/20' };
  }
  if (ball.runsOffBat === 6) {
    return {
      label: '6',
      cls: 'bg-gradient-to-br from-orange-500 to-amber-500 text-white border-orange-600 shadow-sm shadow-orange-500/25',
    };
  }
  if (ball.runsOffBat === 4) {
    return { label: '4', cls: 'bg-orange-100 text-orange-800 border-orange-400' };
  }
  if (ball.extraType === 'wide') {
    return { label: `${ball.totalRuns}Wd`, cls: 'bg-amber-50 text-amber-800 border-amber-300 text-[10px]' };
  }
  if (ball.extraType === 'noball') {
    return { label: `${ball.totalRuns}Nb`, cls: 'bg-amber-50 text-amber-800 border-amber-300 text-[10px]' };
  }
  if (ball.totalRuns === 0) {
    return { label: '0', cls: 'bg-slate-100 text-slate-500 border-slate-200' };
  }
  return { label: String(ball.totalRuns), cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
}

export function BallFeed({ balls, loading }: BallFeedProps) {
  const [selectedOverKey, setSelectedOverKey] = useState<string>('latest');
  const [highlightFilter, setHighlightFilter] = useState<HighlightFilter>('all');

  const overGroups = useMemo(() => {
    const map = new Map<string, { key: string; innings: number; over: number; runs: number; wickets: number }>();
    for (const b of balls) {
      const key = `${b.innings}-${b.over}`;
      const existing = map.get(key) || { key, innings: b.innings, over: b.over, runs: 0, wickets: 0 };
      existing.runs += b.totalRuns;
      if (b.isWicket) existing.wickets += 1;
      map.set(key, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.innings - a.innings || b.over - a.over);
  }, [balls]);

  const filteredBalls = useMemo(() => {
    let list = [...balls].sort((a, b) => b.seq - a.seq);

    if (highlightFilter === 'boundaries') {
      list = list.filter((b) => b.runsOffBat === 4 || b.runsOffBat === 6);
    } else if (highlightFilter === 'wickets') {
      list = list.filter((b) => b.isWicket);
    }

    if (selectedOverKey !== 'latest') {
      list = list.filter((b) => `${b.innings}-${b.over}` === selectedOverKey);
    } else if (highlightFilter === 'all') {
      // Show only the latest 6 deliveries by default — zero long page scrolling!
      list = list.slice(0, 6);
    } else {
      list = list.slice(0, 8);
    }

    return list;
  }, [balls, selectedOverKey, highlightFilter]);

  if (loading && balls.length === 0) {
    return (
      <div className="space-y-2.5" aria-busy="true" aria-label="Loading ball-by-ball feed">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-xl border border-orange-100 bg-white/80" />
        ))}
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-orange-200 bg-white/80 px-6 py-10 text-center">
        <Radio className="h-7 w-7 text-orange-400" aria-hidden="true" />
        <h3 className="mt-2.5 text-sm font-semibold text-slate-800">No deliveries yet</h3>
        <p className="mt-1 max-w-xs text-xs text-slate-500">
          Balls appear here in real time the instant they are bowled.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-orange-200/90 bg-white shadow-lg shadow-orange-500/8 overflow-hidden">
      {/* Compact filter header */}
      <div className="border-b border-orange-100 bg-gradient-to-r from-orange-50/80 via-white to-amber-50/60 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedOverKey('latest')}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                selectedOverKey === 'latest'
                  ? 'bg-orange-500 text-white shadow-sm'
                  : 'bg-orange-100/70 text-orange-800 hover:bg-orange-200/80'
              }`}
            >
              Latest 6
            </button>
            {overGroups.slice(0, 6).map((g) => {
              const active = selectedOverKey === g.key;
              return (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => setSelectedOverKey(g.key)}
                  className={`rounded-full px-2.5 py-1 font-mono text-[10px] font-bold tabular-nums transition ${
                    active
                      ? 'bg-orange-500 text-white shadow-sm'
                      : 'border border-orange-200/80 bg-white text-slate-600 hover:border-orange-400 hover:text-orange-700'
                  }`}
                  title={`Innings ${g.innings}, Over ${g.over}: ${g.runs} runs, ${g.wickets} wickets`}
                >
                  I{g.innings}·O{g.over} ({g.runs})
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 rounded-full border border-orange-200/80 bg-white p-0.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'boundaries', label: '4s/6s' },
                { id: 'wickets', label: 'Wkts' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setHighlightFilter(f.id)}
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                  highlightFilter === f.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-500 hover:text-orange-700'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Compact timeline body — fits cleanly on one screen */}
      {filteredBalls.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
          <Flame className="h-6 w-6 text-orange-300" aria-hidden="true" />
          <p className="mt-1.5 text-xs font-medium text-slate-500">
            No {highlightFilter === 'wickets' ? 'wickets' : 'boundaries'} in this selection yet.
          </p>
        </div>
      ) : (
        <div
          className="relative divide-y divide-orange-100/70"
          role="log"
          aria-live="polite"
          aria-label="Ball by ball commentary"
        >
          {filteredBalls.map((ball, index) => {
            const badge = ballBadge(ball);
            const overLabel = `${ball.over - 1}.${ball.ballInOver}`;
            return (
              <article
                key={ball.seq}
                className={`animate-slide-in flex items-center gap-3 px-4 py-2.5 transition hover:bg-orange-50/40 ${
                  index === 0 && selectedOverKey === 'latest' && highlightFilter === 'all'
                    ? 'bg-orange-50/35'
                    : ''
                }`}
              >
                <div className="flex shrink-0 flex-col items-center gap-0.5">
                  <span
                    className={`flex h-8 w-8 items-center justify-center rounded-full border font-mono text-xs font-extrabold tabular-nums ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                  <span className="font-mono text-[9px] font-bold text-slate-400 tabular-nums">
                    {overLabel}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-bold text-slate-900">
                      {ball.bowler} <span className="font-normal text-slate-400">to</span>{' '}
                      {ball.batter}
                    </p>
                    <span className="shrink-0 font-mono text-[10px] font-semibold text-orange-600/80 tabular-nums">
                      #{ball.seq}
                    </span>
                  </div>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-600">
                    <Sparkles className="h-3 w-3 shrink-0 text-orange-500" aria-hidden="true" />
                    <span className="truncate">
                      {ball.commentary ||
                        (ball.isWicket
                          ? `WICKET! ${ball.dismissedPlayer || ball.batter} out.`
                          : `${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'}`)}
                    </span>
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
