import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Bot,
  LogOut,
  MessageSquare,
  Radio,
  Target,
  User as UserIcon,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  api,
  cacheMatchSnapshot,
  clearAuth,
  getCachedMatchSnapshot,
  getStoredToken,
  getStoredUser,
} from './api';
import type {
  BallEvent,
  ChatMessage,
  InningsHighlight,
  LeaderboardEntry,
  MatchSnapshot,
  PredictionRecord,
  User,
} from './types';
import { Scoreboard } from './components/Scoreboard';
import { MatchInsights } from './components/MatchInsights';
import { BallFeed } from './components/BallFeed';
import { PredictionsPanel } from './components/PredictionsPanel';
import { ChatPanel } from './components/ChatPanel';
import { AskMatchPanel } from './components/AskMatchPanel';
import { AuthModal } from './components/AuthModal';
import { LoginPage } from './components/LoginPage';
import { WelcomePage } from './components/WelcomePage';

type Tab = 'feed' | 'predict' | 'chat' | 'ask';
type WsState = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(() => Boolean(getStoredToken()));
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);
  const [showWelcome, setShowWelcome] = useState<boolean>(true);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'signup'>('login');
  const [authOpen, setAuthOpen] = useState(false);

  const [matches, setMatches] = useState<MatchSnapshot[]>([]);
  const [activeMatchId, setActiveMatchId] = useState<string>('demo');
  const [match, setMatch] = useState<MatchSnapshot | null>(() => getCachedMatchSnapshot('demo'));
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsState, setWsState] = useState<WsState>('connecting');
  const [tab, setTab] = useState<Tab>('feed');
  const [simulating, setSimulating] = useState(false);
  const [wicketAlerts, setWicketAlerts] = useState(false);
  const [flashEvent, setFlashEvent] = useState<{ label: string; sub: string; tone: 'six' | 'four' | 'wicket' } | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  const lastSeqRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const wicketAlertsRef = useRef(wicketAlerts);
  const userRef = useRef(user);

  useEffect(() => {
    wicketAlertsRef.current = wicketAlerts;
  }, [wicketAlerts]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const loadInitialMatchData = useCallback(async (matchId: string) => {
    setLoading(true);
    setError(null);
    try {
      const [allMatches, snapshot, ballsRes, chatRes, lbRes] = await Promise.all([
        api.getMatches(),
        api.getMatch(matchId),
        api.getBalls(matchId, 0),
        api.getChat(matchId),
        api.getLeaderboard(matchId),
      ]);
      setMatches(allMatches.matches);
      setMatch(snapshot);
      cacheMatchSnapshot(snapshot);
      setBalls(ballsRes.balls.slice(-150));
      lastSeqRef.current = ballsRes.lastSeq || snapshot.lastSeq || 0;
      setChatMessages(chatRes.messages);
      setLeaderboard(lbRes.leaderboard);
    } catch {
      const cached = getCachedMatchSnapshot(matchId);
      if (cached) {
        setMatch(cached);
        setError('Offline mode: showing cached scorecard. Reconnecting when online...');
      } else {
        setError('Unable to reach Krikbuzz Live server. Retrying...');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMyPredictions = useCallback(async (matchId: string) => {
    if (!getStoredUser()) {
      setMyPredictions([]);
      return;
    }
    try {
      const res = await api.getMyPredictions(matchId);
      setMyPredictions(res.predictions);
    } catch {
      // ignore
    }
  }, []);

  // Verify stored token with backend on startup — if invalid or expired, stay on LoginPage
  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setAuthChecking(false);
      return;
    }

    let cancelled = false;
    api
      .me()
      .then((res) => {
        if (!cancelled) {
          setUser(res.user);
          setSessionMessage(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          clearAuth();
          setUser(null);
          setSessionMessage('Your session expired. Please sign in again.');
        }
      })
      .finally(() => {
        if (!cancelled) setAuthChecking(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    loadInitialMatchData(activeMatchId);
  }, [user, activeMatchId, loadInitialMatchData]);

  // Live polling fallback when WebSocket isn't available (e.g. Vercel serverless hosting)
  useEffect(() => {
    if (!user || wsState === 'connected') return;
    const poll = window.setInterval(async () => {
      try {
        const [allMatches, snapshot, ballsRes, chatRes, lbRes] = await Promise.all([
          api.getMatches(),
          api.getMatch(activeMatchId),
          api.getBalls(activeMatchId, lastSeqRef.current),
          api.getChat(activeMatchId),
          api.getLeaderboard(activeMatchId),
        ]);
        setMatches(allMatches.matches);
        setMatch(snapshot);
        cacheMatchSnapshot(snapshot);
        if (ballsRes.balls.length > 0) {
          const newest = ballsRes.balls[ballsRes.balls.length - 1];
          lastSeqRef.current = Math.max(lastSeqRef.current, newest.seq);
          setBalls((prev) => {
            const seen = new Set(prev.map((b) => b.seq));
            const fresh = ballsRes.balls.filter((b) => !seen.has(b.seq));
            return fresh.length ? [...prev, ...fresh].slice(-150) : prev;
          });
        }
        setChatMessages(chatRes.messages);
        setLeaderboard(lbRes.leaderboard);
        if (userRef.current) loadMyPredictions(activeMatchId);
      } catch {
        // ignore transient poll errors
      }
    }, 2500);
    return () => window.clearInterval(poll);
  }, [user, wsState, activeMatchId, loadMyPredictions]);

  useEffect(() => {
    if (user) loadMyPredictions(activeMatchId);
    else setMyPredictions([]);
  }, [user, activeMatchId, loadMyPredictions]);

  // WebSocket connection with automatic reconnect & `since=<seq>` catch-up (M3)
  useEffect(() => {
    if (!user) return;
    let disposed = false;
    let attempt = 0;

    function connect() {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const rawWs = (import.meta.env.VITE_WS_URL || '').trim().replace(/\/+$/, '');
      const configuredWs = rawWs.includes('your-backend-name') ? '' : rawWs;
      const wsOrigin = configuredWs || `${protocol}//${window.location.host}`;
      const url = `${wsOrigin}/ws?matchId=${encodeURIComponent(activeMatchId)}&since=${lastSeqRef.current}`;

      setWsState(attempt === 0 ? 'connecting' : 'reconnecting');
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setWsState('connected');
        setError(null);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);

          if (msg.type === 'ball') {
            const ball = msg as BallEvent;
            if (ball.seq > lastSeqRef.current) {
              lastSeqRef.current = ball.seq;
            }

            setBalls((prev) => {
              if (prev.some((b) => b.seq === ball.seq)) return prev;
              return [...prev.slice(-99), ball];
            });

            if (ball.scoreboard) {
              setMatch((prev) => {
                if (!prev) return prev;
                const cycleChanged = ball.match?.cycle !== undefined && ball.match.cycle !== prev.cycle;
                const updated: MatchSnapshot = {
                  ...prev,
                  ...(ball.match || {}),
                  summaries: cycleChanged ? [] : prev.summaries,
                  lastSeq: Math.max(prev.lastSeq, ball.seq),
                  scoreboard: ball.scoreboard!,
                };
                cacheMatchSnapshot(updated);
                return updated;
              });
              // Keep top match selector pill live in sync with the backend scoreboard
              setMatches((prev) =>
                prev.map((m) =>
                  m.id === activeMatchId
                    ? {
                        ...m,
                        ...(ball.match || {}),
                        lastSeq: Math.max(m.lastSeq, ball.seq),
                        scoreboard: ball.scoreboard!,
                      }
                    : m
                )
              );
            }

            // Broadcast-style live celebration flash for 6 / 4 / Wicket
            if (ball.isWicket || ball.runsOffBat === 6 || ball.runsOffBat === 4) {
              if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
              setFlashEvent(
                ball.isWicket
                  ? {
                      label: 'WICKET!',
                      sub: `${ball.bowler} removes ${ball.dismissedPlayer || ball.batter}`,
                      tone: 'wicket',
                    }
                  : ball.runsOffBat === 6
                    ? {
                        label: 'MAXIMUM! 6',
                        sub: `${ball.batter} launches ${ball.bowler} out of the park`,
                        tone: 'six',
                      }
                    : {
                        label: 'FOUR! 4',
                        sub: `${ball.batter} finds the boundary off ${ball.bowler}`,
                        tone: 'four',
                      }
              );
              flashTimerRef.current = window.setTimeout(() => setFlashEvent(null), 2400);
            }

            // Bonus: Wicket browser push notification
            if (
              ball.isWicket &&
              wicketAlertsRef.current &&
              'Notification' in window &&
              Notification.permission === 'granted'
            ) {
              new Notification('WICKET! — Krikbuzz Live', {
                body: `${ball.bowler} removes ${ball.dismissedPlayer || ball.batter}${ball.wicketType ? ` (${ball.wicketType})` : ''}!`,
              });
            }
          } else if (msg.type === 'commentary') {
            setBalls((prev) =>
              prev.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.commentary } : b))
            );
          } else if (msg.type === 'chat') {
            setChatMessages((prev) => {
              if (prev.some((m) => m.id === msg.id)) return prev;
              return [...prev.slice(-149), msg as ChatMessage];
            });
          } else if (msg.type === 'over_scored') {
            if (Array.isArray(msg.leaderboard)) {
              setLeaderboard(msg.leaderboard);
            }
            if (userRef.current) {
              loadMyPredictions(activeMatchId);
            }
          } else if (msg.type === 'innings_summary') {
            const summary: InningsHighlight = {
              innings: msg.innings,
              battingTeam: msg.battingTeam,
              runs: msg.runs,
              wickets: msg.wickets,
              overs: msg.overs,
              highlights: msg.highlights,
              createdAt: msg.createdAt,
            };
            setMatch((prev) => {
              if (!prev) return prev;
              const filtered = prev.summaries.filter((s) => s.innings !== summary.innings);
              return { ...prev, summaries: [...filtered, summary] };
            });
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        attempt += 1;
        setWsState(navigator.onLine ? 'reconnecting' : 'offline');
        const delay = Math.min(8000, 1000 * 2 ** Math.min(attempt - 1, 3));
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [user, activeMatchId, loadMyPredictions]);

  async function toggleWicketAlerts() {
    if (!('Notification' in window)) return;
    if (wicketAlerts) {
      setWicketAlerts(false);
      return;
    }
    const perm = await Notification.requestPermission();
    setWicketAlerts(perm === 'granted');
  }

  async function handleSimulate(outcome?: string) {
    setSimulating(true);
    try {
      await api.simulateBall(activeMatchId, outcome);
    } catch (err) {
      console.error(err);
    } finally {
      setSimulating(false);
    }
  }

  function handleLogout() {
    clearAuth();
    setUser(null);
    setMyPredictions([]);
    setSessionMessage(null);
  }

  // 1. Checking existing token with backend
  if (authChecking) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 text-2xl font-extrabold text-white shadow-lg shadow-orange-500/30 animate-pulse">
          K
        </div>
        <p className="text-xs font-medium text-slate-600">Verifying session with server...</p>
      </div>
    );
  }

  // 2. Flow: 3D Welcome Page first -> Sign In / Sign Up Page -> Main Match Centre
  if (!user) {
    if (showWelcome) {
      return (
        <WelcomePage
          onEnter={(mode) => {
            setAuthInitialMode(mode);
            setShowWelcome(false);
          }}
        />
      );
    }
    return (
      <LoginPage
        initialMode={authInitialMode}
        sessionMessage={sessionMessage}
        onBack={() => setShowWelcome(true)}
        onSuccess={(authenticatedUser) => {
          setSessionMessage(null);
          setUser(authenticatedUser);
        }}
      />
    );
  }

  const tabs: { id: Tab; label: string; icon: typeof Radio }[] = [
    { id: 'feed', label: 'Live Feed', icon: Radio },
    { id: 'predict', label: 'Predict', icon: Target },
    { id: 'chat', label: 'Fan Chat', icon: MessageSquare },
    { id: 'ask', label: 'Ask AI', icon: Bot },
  ];

  return (
    <div className="min-h-screen pb-20 lg:pb-10">
      {/* Top sticky header */}
      <header className="sticky top-0 z-30 border-b border-orange-200/80 bg-white/90 shadow-sm shadow-orange-500/5 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 font-extrabold text-white shadow-md shadow-orange-500/25">
              K
            </div>
            <div className="truncate">
              <h1 className="text-sm font-extrabold tracking-tight text-slate-900 sm:text-base">
                Krikbuzz <span className="text-orange-600">Live</span>
              </h1>
              <p className="hidden text-[10px] font-medium text-slate-500 sm:block">
                Real-time match centre
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Connection status pill */}
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                wsState === 'connected'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : wsState === 'offline'
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
              title="WebSocket connection status"
            >
              {wsState === 'connected' ? (
                <Wifi className="h-3 w-3" aria-hidden="true" />
              ) : (
                <WifiOff className="h-3 w-3" aria-hidden="true" />
              )}
              <span className="hidden capitalize sm:inline">{wsState}</span>
            </span>

            {/* Bonus: Wicket alert bell */}
            <button
              type="button"
              onClick={toggleWicketAlerts}
              aria-label={wicketAlerts ? 'Disable wicket alerts' : 'Enable wicket alerts'}
              title={wicketAlerts ? 'Wicket alerts ON' : 'Enable wicket notifications'}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border transition ${
                wicketAlerts
                  ? 'border-orange-400 bg-orange-50 text-orange-600'
                  : 'border-orange-100 bg-orange-50/50 text-slate-500 hover:border-orange-300 hover:text-orange-600'
              }`}
            >
              {wicketAlerts ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
            </button>

            {/* Auth control */}
            {user ? (
              <div className="flex items-center gap-1.5">
                <span className="hidden items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50/60 px-2.5 py-1 text-xs font-semibold text-slate-800 sm:inline-flex">
                  <UserIcon className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
                  {user.name}
                  {user.role === 'admin' && (
                    <span className="rounded bg-orange-500 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                      Admin
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Log out"
                  title="Log out"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-orange-100 bg-orange-50/50 text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm shadow-orange-500/25 transition hover:from-orange-600 hover:to-amber-600"
              >
                Sign In
              </button>
            )}
          </div>
        </div>

        {/* Match selector bar */}
        {matches.length > 1 && (
          <div className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 pb-2.5 custom-scroll">
            {matches.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setActiveMatchId(m.id)}
                className={`shrink-0 rounded-full border px-3.5 py-1 text-[11px] font-bold transition ${
                  activeMatchId === m.id
                    ? 'border-orange-500 bg-gradient-to-r from-orange-500 to-amber-500 text-white shadow-sm shadow-orange-500/25'
                    : 'border-orange-200 bg-orange-50/60 text-slate-700 hover:border-orange-400 hover:bg-orange-100'
                }`}
              >
                {m.teamA} vs {m.teamB}
                <span className="ml-1.5 font-mono text-[10px] opacity-90 tabular-nums">
                  {m.scoreboard.runs}/{m.scoreboard.wickets}
                </span>
              </button>
            ))}
          </div>
        )}
      </header>

      {/* Main content */}
      <main className="mx-auto max-w-6xl px-4 pt-5">
        {error && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900"
          >
            {error}
          </div>
        )}

        {loading && !match ? (
          <div className="space-y-4" aria-busy="true">
            <div className="h-56 animate-pulse rounded-2xl border border-orange-100 bg-white/80" />
            <div className="h-72 animate-pulse rounded-2xl border border-orange-100 bg-white/80" />
          </div>
        ) : match ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left column: Scoreboard + Visual Insights + Live Feed */}
            <div className="space-y-4 lg:col-span-7">
              {flashEvent && (
                <div
                  role="status"
                  aria-live="assertive"
                  className={`animate-slide-in flex items-center justify-between rounded-2xl px-4 py-2.5 text-white shadow-lg ${
                    flashEvent.tone === 'wicket'
                      ? 'bg-gradient-to-r from-red-600 to-rose-500 shadow-red-500/30'
                      : flashEvent.tone === 'six'
                        ? 'bg-gradient-to-r from-orange-600 via-orange-500 to-amber-500 shadow-orange-500/35'
                        : 'bg-gradient-to-r from-amber-500 to-orange-500 shadow-amber-500/30'
                  }`}
                >
                  <span className="font-mono text-sm font-extrabold tracking-wide">
                    {flashEvent.label}
                  </span>
                  <span className="text-xs font-semibold opacity-95">{flashEvent.sub}</span>
                </div>
              )}

              <Scoreboard
                match={match}
                isAdmin={user?.role === 'admin'}
                onSimulate={handleSimulate}
                simulating={simulating}
              />

              <MatchInsights
                match={match}
                cycleBalls={balls.filter((b) => b.cycle === match.cycle)}
              />

              {/* Desktop always shows Ball Feed; mobile shows active tab */}
              <div className={tab === 'feed' ? 'block' : 'hidden lg:block'}>
                <div className="mb-2.5 flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                    <Radio className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
                    Ball-by-Ball Commentary
                  </h2>
                  <span className="font-mono text-[11px] font-semibold text-orange-700 tabular-nums">
                    {balls.filter((b) => b.cycle === match.cycle).length} balls this match
                  </span>
                </div>
                <BallFeed balls={balls.filter((b) => b.cycle === match.cycle)} loading={loading} />
              </div>
            </div>

            {/* Right column: Predictions / Chat / Ask AI */}
            <div className="space-y-4 lg:col-span-5">
              {/* Desktop panel tabs */}
              <div
                role="tablist"
                aria-label="Match centre tools"
                className="hidden grid-cols-3 rounded-xl border border-orange-200 bg-white p-1 shadow-sm shadow-orange-500/5 lg:grid"
              >
                {tabs.slice(1).map((t) => {
                  const Icon = t.icon;
                  const active = (tab === 'feed' ? 'predict' : tab) === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTab(t.id)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition ${
                        active
                          ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-white shadow-sm shadow-orange-500/25'
                          : 'text-slate-600 hover:bg-orange-50 hover:text-orange-700'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {/* Predict */}
              <div className={tab === 'predict' ? 'block' : tab === 'feed' ? 'hidden lg:block' : 'hidden'}>
                <PredictionsPanel
                  match={match}
                  user={user}
                  myPredictions={myPredictions}
                  leaderboard={leaderboard}
                  onRequireAuth={() => setAuthOpen(true)}
                  onPredictionSubmitted={(pred) => {
                    setMyPredictions((prev) => [pred, ...prev]);
                    api.getLeaderboard(activeMatchId).then((r) => setLeaderboard(r.leaderboard));
                  }}
                />
              </div>

              {/* Chat */}
              <div className={tab === 'chat' ? 'block' : 'hidden'}>
                <ChatPanel
                  matchId={activeMatchId}
                  user={user}
                  messages={chatMessages}
                  onRequireAuth={() => setAuthOpen(true)}
                />
              </div>

              {/* Ask AI */}
              <div className={tab === 'ask' ? 'block' : 'hidden'}>
                <AskMatchPanel matchId={activeMatchId} />
              </div>
            </div>
          </div>
        ) : null}
      </main>

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-orange-200 bg-white/95 shadow-[0_-4px_20px_rgba(249,115,22,0.08)] backdrop-blur-md lg:hidden"
      >
        <div className="grid grid-cols-4">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center gap-1 py-2.5 text-[10px] font-bold transition ${
                  active ? 'text-orange-600' : 'text-slate-500'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {t.label}
              </button>
            );
          })}
        </div>
      </nav>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={(u) => setUser(u)}
      />
    </div>
  );
}
