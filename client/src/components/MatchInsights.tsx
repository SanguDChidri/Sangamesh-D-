import { BarChart3, Flame, TrendingUp } from 'lucide-react';
import type { BallEvent, MatchSnapshot } from '../types';

interface MatchInsightsProps {
  match: MatchSnapshot;
  cycleBalls: BallEvent[];
}

export function MatchInsights({ match, cycleBalls }: MatchInsightsProps) {
  const innBalls = cycleBalls.filter((b) => b.innings === match.innings);

  // Compute real over-by-over totals & wickets strictly from backend ball records
  const overMap = new Map<number, { runs: number; wickets: number; fours: number; sixes: number }>();
  for (let o = 1; o <= match.oversLimit; o++) {
    overMap.set(o, { runs: 0, wickets: 0, fours: 0, sixes: 0 });
  }
  let dotCount = 0;
  let legalCount = 0;
  let boundaryCount = 0;
  for (const b of innBalls) {
    const entry = overMap.get(b.over) || { runs: 0, wickets: 0, fours: 0, sixes: 0 };
    entry.runs += b.totalRuns;
    if (b.isWicket) entry.wickets += 1;
    if (b.runsOffBat === 4) {
      entry.fours += 1;
      boundaryCount += 1;
    }
    if (b.runsOffBat === 6) {
      entry.sixes += 1;
      boundaryCount += 1;
    }
    if (b.legalBall) {
      legalCount += 1;
      if (b.totalRuns === 0) dotCount += 1;
    }
    overMap.set(b.over, entry);
  }

  const overs = Array.from(overMap.entries()).map(([over, data]) => ({ over, ...data }));
  const maxRuns = Math.max(12, ...overs.map((o) => o.runs));
  const dotPct = legalCount > 0 ? Math.round((dotCount / legalCount) * 100) : 0;
  const boundaryPct = legalCount > 0 ? Math.round((boundaryCount / legalCount) * 100) : 0;
  const currentOverNum = match.scoreboard.currentOver;

  // Current over legal balls progress (0..6)
  const ballsInCurrentOver = innBalls.filter((b) => b.over === currentOverNum);
  const legalInCurrentOver = ballsInCurrentOver.filter((b) => b.legalBall);

  // Target chase progress bar for 2nd innings
  const chasePct =
    match.innings === 2 && match.target && match.target > 0
      ? Math.min(100, Math.round((match.scoreboard.runs / match.target) * 100))
      : null;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {/* Live Manhattan Over-by-Over Chart */}
      <div className="rounded-2xl border border-orange-200/90 bg-white p-4 shadow-lg shadow-orange-500/8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <BarChart3 className="h-4 w-4 text-orange-500" aria-hidden="true" />
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
              Over Momentum
            </h3>
          </div>
          <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-700">
            Inn {match.innings}
          </span>
        </div>

        <div
          className="mt-4 flex h-28 items-end justify-between gap-2 px-1"
          role="img"
          aria-label="Runs scored per over bar chart"
        >
          {overs.map((o) => {
            const pct = o.runs > 0 ? Math.max(12, Math.round((o.runs / maxRuns) * 100)) : 4;
            const isCurrent = o.over === currentOverNum && match.status === 'live';
            const barClass =
              o.runs >= 12
                ? 'from-orange-600 via-orange-500 to-amber-400'
                : o.runs >= 7
                  ? 'from-orange-500 to-amber-400'
                  : o.runs > 0
                    ? 'from-amber-400 to-yellow-300'
                    : 'from-slate-200 to-slate-200';
            return (
              <div key={o.over} className="flex flex-1 flex-col items-center gap-1">
                <div className="flex h-4 items-center gap-0.5">
                  {Array.from({ length: Math.min(3, o.wickets) }).map((_, i) => (
                    <span
                      key={i}
                      title="Wicket in this over"
                      className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-red-500 text-[8px] font-extrabold text-white shadow-sm"
                    >
                      W
                    </span>
                  ))}
                  {o.wickets === 0 && o.runs > 0 && (
                    <span className="font-mono text-[10px] font-bold text-slate-600 tabular-nums">
                      {o.runs}
                    </span>
                  )}
                </div>
                <div className="relative flex h-20 w-full items-end justify-center">
                  <div
                    className={`w-full max-w-[2.25rem] rounded-t-lg bg-gradient-to-t ${barClass} transition-all duration-500 ${
                      isCurrent ? 'ring-2 ring-orange-400 ring-offset-1' : ''
                    }`}
                    style={{ height: `${pct}%` }}
                    title={`Over ${o.over}: ${o.runs} runs, ${o.wickets} wkts`}
                  />
                </div>
                <span
                  className={`font-mono text-[10px] font-bold tabular-nums ${
                    isCurrent ? 'text-orange-600' : 'text-slate-400'
                  }`}
                >
                  O{o.over}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Over Tracker & Match Pressure */}
      <div className="flex flex-col justify-between rounded-2xl border border-orange-200/90 bg-white p-4 shadow-lg shadow-orange-500/8">
        <div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Flame className="h-4 w-4 text-orange-500" aria-hidden="true" />
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                This Over ({Math.min(currentOverNum, match.oversLimit)})
              </h3>
            </div>
            <span className="font-mono text-[10px] font-bold text-slate-500 tabular-nums">
              {legalInCurrentOver.length}/6 legal
            </span>
          </div>

          {/* 6-slot visual over progress meter */}
          <div className="mt-3 grid grid-cols-6 gap-1.5" aria-label="Current over delivery slots">
            {[0, 1, 2, 3, 4, 5].map((idx) => {
              const b = legalInCurrentOver[idx];
              const isNext = idx === legalInCurrentOver.length && match.status === 'live';
              let cls = 'border-dashed border-orange-200 bg-orange-50/40 text-slate-300';
              let label = '·';
              if (b) {
                if (b.isWicket) {
                  cls = 'border-red-600 bg-red-500 text-white shadow-sm';
                  label = 'W';
                } else if (b.runsOffBat === 6) {
                  cls = 'border-orange-600 bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-sm';
                  label = '6';
                } else if (b.runsOffBat === 4) {
                  cls = 'border-orange-400 bg-orange-100 text-orange-800';
                  label = '4';
                } else if (b.totalRuns === 0) {
                  cls = 'border-slate-300 bg-slate-100 text-slate-600';
                  label = '0';
                } else {
                  cls = 'border-emerald-300 bg-emerald-50 text-emerald-700';
                  label = String(b.totalRuns);
                }
              } else if (isNext) {
                cls = 'border-orange-500 bg-orange-50 text-orange-500 animate-pulse';
              }
              return (
                <div
                  key={idx}
                  className={`flex h-9 items-center justify-center rounded-xl border font-mono text-xs font-extrabold tabular-nums transition-all ${cls}`}
                >
                  {label}
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom insight metrics (computed strictly from stored balls) */}
        <div className="mt-4 space-y-2.5 border-t border-orange-100 pt-3">
          {chasePct !== null ? (
            <div>
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span className="inline-flex items-center gap-1 text-orange-700">
                  <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                  Chase Progress
                </span>
                <span className="font-mono text-slate-800 tabular-nums">
                  {match.scoreboard.runs}/{match.target} ({chasePct}%)
                </span>
              </div>
              <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-orange-100">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-orange-500 via-amber-500 to-orange-600 transition-all duration-500"
                  style={{ width: `${chasePct}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-orange-50/70 px-3 py-2 text-center">
                <div className="text-[10px] font-bold uppercase tracking-wider text-orange-700">
                  Boundary %
                </div>
                <div className="font-mono text-sm font-extrabold text-orange-600 tabular-nums">
                  {boundaryPct}%
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2 text-center">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Dot Ball %
                </div>
                <div className="font-mono text-sm font-extrabold text-slate-700 tabular-nums">
                  {dotPct}%
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
