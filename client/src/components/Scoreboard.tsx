import { Flame, ShieldAlert, Trophy, Zap } from 'lucide-react';
import type { MatchSnapshot, RecentBallChip } from '../types';

function chipStyle(chip: RecentBallChip) {
  if (chip.isWicket) return 'bg-red-500 text-white border-red-600 font-bold shadow-sm shadow-red-500/20';
  if (chip.runsOffBat === 6) return 'bg-gradient-to-br from-orange-500 to-amber-500 text-white border-orange-600 font-bold shadow-sm shadow-orange-500/25';
  if (chip.runsOffBat === 4) return 'bg-orange-100 text-orange-800 border-orange-400 font-bold';
  if (chip.extraType) return 'bg-amber-50 text-amber-800 border-amber-300 text-[11px] font-semibold';
  if (chip.totalRuns === 0) return 'bg-slate-100 text-slate-500 border-slate-200';
  return 'bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold';
}

interface ScoreboardProps {
  match: MatchSnapshot;
  isAdmin: boolean;
  onSimulate?: (outcome?: string) => void;
  simulating?: boolean;
}

export function Scoreboard({ match, isAdmin, onSimulate, simulating }: ScoreboardProps) {
  const { scoreboard } = match;
  const activeBatter = scoreboard.batters[0];
  const secondBatter = scoreboard.batters[1];
  const currentBowlerName = scoreboard.lastBall?.bowler;
  const activeBowler =
    (currentBowlerName
      ? scoreboard.bowlers.find((b) => b.name === currentBowlerName)
      : undefined) || scoreboard.bowlers[0];

  return (
    <section
      aria-label="Live scoreboard"
      className="relative overflow-hidden rounded-2xl border border-orange-200/90 bg-white p-4 shadow-xl shadow-orange-500/8 sm:p-6"
    >
      {/* Top orange accent strip */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-orange-500 via-amber-500 to-orange-600" />
      <div className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-orange-200/40 blur-3xl" />

      {/* Header row */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2">
          {match.status === 'live' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-300 bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-orange-700">
              <span className="h-2 w-2 rounded-full bg-orange-500 animate-live-dot" aria-hidden="true" />
              Live • Inn {match.innings}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-800">
              <Trophy className="h-3 w-3" aria-hidden="true" />
              Result
            </span>
          )}
          <span className="text-xs font-medium text-slate-500">
            {match.oversLimit} Ov Match {match.isDemo ? '• Demo Loop' : ''}
          </span>
        </div>

        <span className="rounded-md bg-orange-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-orange-700 tabular-nums">
          SEQ #{match.lastSeq}
        </span>
      </div>

      {/* Main score display */}
      <div className="relative mt-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-orange-600">
            {match.battingTeam} batting
          </p>
          <div className="mt-1 flex items-baseline gap-3">
            <h2
              aria-live="polite"
              className="font-mono text-4xl font-extrabold tracking-tight text-slate-900 tabular-nums sm:text-5xl"
            >
              {scoreboard.runs}
              <span className="text-orange-500">/</span>
              {scoreboard.wickets}
            </h2>
            <span className="font-mono text-lg font-semibold text-slate-500 tabular-nums sm:text-xl">
              ({scoreboard.overs} ov)
            </span>
          </div>
          {match.resultText ? (
            <p className="mt-1.5 text-sm font-bold text-orange-600">{match.resultText}</p>
          ) : match.innings === 2 && match.target != null ? (
            <p className="mt-1.5 text-sm font-medium text-slate-700 tabular-nums">
              Target <span className="font-bold text-orange-700">{match.target}</span> • Need{' '}
              <span className="font-bold text-slate-900">{scoreboard.runsNeeded}</span> in{' '}
              <span className="font-bold text-slate-900">{scoreboard.ballsRemaining}</span> balls
              {scoreboard.requiredRunRate != null && (
                <span className="text-slate-500"> (RRR {scoreboard.requiredRunRate})</span>
              )}
            </p>
          ) : (
            <p className="mt-1.5 text-xs font-medium text-slate-500">
              vs {match.bowlingTeam} • {scoreboard.fours}×4 • {scoreboard.sixes}×6 •{' '}
              {scoreboard.extras} ext
            </p>
          )}
        </div>

        {/* Stat pills */}
        <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center">
          <div className="rounded-xl border border-orange-200 bg-gradient-to-br from-orange-50 to-amber-50 px-3 py-2 text-center">
            <div className="text-[10px] font-bold uppercase tracking-wider text-orange-700">CRR</div>
            <div className="font-mono text-base font-extrabold text-orange-600 tabular-nums">
              {scoreboard.runRate.toFixed(2)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {match.innings === 2 ? '1st Inn' : 'Overs'}
            </div>
            <div className="font-mono text-base font-bold text-slate-800 tabular-nums">
              {match.innings === 2
                ? `${match.innings1.runs}/${match.innings1.wickets}`
                : `${scoreboard.overs}/${match.oversLimit}`}
            </div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700">4s / 6s</div>
            <div className="font-mono text-base font-bold text-amber-700 tabular-nums">
              {scoreboard.fours}/{scoreboard.sixes}
            </div>
          </div>
        </div>
      </div>

      {/* Recent balls ticker */}
      <div className="relative mt-4 flex items-center gap-2 overflow-x-auto pb-1 custom-scroll" aria-label="Recent deliveries">
        <span className="shrink-0 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          Recent
        </span>
        {scoreboard.recentBalls.length === 0 ? (
          <span className="text-xs text-slate-400">Waiting for first delivery...</span>
        ) : (
          scoreboard.recentBalls.map((chip) => (
            <span
              key={chip.seq}
              className={`inline-flex h-8 min-w-[2rem] shrink-0 items-center justify-center rounded-full border px-2 font-mono text-xs tabular-nums ${chipStyle(chip)}`}
            >
              {chip.label}
            </span>
          ))
        )}
      </div>

      {/* Batters & Bowler strip */}
      <div className="relative mt-4 grid grid-cols-1 gap-2.5 border-t border-orange-100 pt-3 sm:grid-cols-2">
        <div className="rounded-xl border border-orange-100 bg-orange-50/40 px-3 py-2.5">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-orange-700">
            <span>Top Batters</span>
            <span>R (B) • SR</span>
          </div>
          {activeBatter ? (
            <div className="mt-1.5 space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900">
                  {activeBatter.name}
                  {!activeBatter.out && <span className="ml-1 font-bold text-orange-500">*</span>}
                </span>
                <span className="font-mono font-medium text-slate-700 tabular-nums">
                  {activeBatter.runs} ({activeBatter.balls}) • {activeBatter.strikeRate}
                </span>
              </div>
              {secondBatter && (
                <div className="flex items-center justify-between text-slate-500">
                  <span>
                    {secondBatter.name}
                    {!secondBatter.out && <span className="ml-1 font-bold text-orange-500">*</span>}
                  </span>
                  <span className="font-mono tabular-nums">
                    {secondBatter.runs} ({secondBatter.balls}) • {secondBatter.strikeRate}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <p className="mt-1 text-xs text-slate-400">Innings starting soon</p>
          )}
        </div>

        <div className="rounded-xl border border-orange-100 bg-orange-50/40 px-3 py-2.5">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-orange-700">
            <span>Current Bowler</span>
            <span>O • W-R • Econ</span>
          </div>
          {activeBowler ? (
            <div className="mt-1.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900">{activeBowler.name}</span>
              <span className="font-mono font-medium text-slate-700 tabular-nums">
                {activeBowler.overs} • {activeBowler.wickets}-{activeBowler.runs} • {activeBowler.economy}
              </span>
            </div>
          ) : (
            <p className="mt-1 text-xs text-slate-400">No overs bowled yet</p>
          )}
        </div>
      </div>

      {/* G2: Innings Highlights if available */}
      {match.summaries.length > 0 && (
        <div className="relative mt-3 rounded-xl border border-orange-200 bg-gradient-to-r from-orange-50 to-amber-50 p-3">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-orange-700">
            <Flame className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
            AI Innings Summary — {match.summaries[match.summaries.length - 1].battingTeam}
          </div>
          <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
            {match.summaries[match.summaries.length - 1].highlights.map((h, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-0.5 font-bold text-orange-500">•</span>
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Admin quick simulate bar */}
      {isAdmin && onSimulate && (
        <div className="relative mt-4 flex flex-wrap items-center gap-2 border-t border-orange-100 pt-3">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-orange-700">
            <ShieldAlert className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
            Admin Bowl
          </span>
          {(['', '4', '6', 'wicket', 'wide', 'noball'] as const).map((outcome) => (
            <button
              key={outcome || 'auto'}
              type="button"
              disabled={simulating}
              onClick={() => onSimulate(outcome || undefined)}
              className="inline-flex items-center gap-1 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-800 transition hover:border-orange-400 hover:bg-orange-100 disabled:opacity-50"
            >
              <Zap className="h-3 w-3 text-orange-500" aria-hidden="true" />
              {outcome ? outcome.toUpperCase() : 'Random'}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
