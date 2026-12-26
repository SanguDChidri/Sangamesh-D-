import { FormEvent, MouseEvent, useRef, useState } from 'react';
import { AlertCircle, Eye, EyeOff, Lock, Mail, Radio, ShieldCheck, User as UserIcon } from 'lucide-react';
import { api, ApiError, saveAuth } from '../api';
import type { User } from '../types';

interface LoginPageProps {
  onSuccess: (user: User) => void;
  sessionMessage?: string | null;
  initialMode?: 'login' | 'signup';
  onBack?: () => void;
}

interface BurstItem {
  id: number;
  x: number;
  y: number;
  variant: 'both' | 'bat' | 'ball';
}

function CricketBatBallSVG({ variant = 'both', className = 'h-14 w-14' }: { variant?: 'both' | 'bat' | 'ball'; className?: string }) {
  return (
    <svg viewBox="0 0 80 80" className={className} aria-hidden="true">
      {(variant === 'both' || variant === 'bat') && (
        <g transform="rotate(-32 40 40)">
          {/* Handle */}
          <rect x="36" y="4" width="8" height="22" rx="4" fill="#1e293b" />
          <rect x="36" y="10" width="8" height="3" fill="#f97316" />
          <rect x="36" y="16" width="8" height="3" fill="#f97316" />
          {/* Blade */}
          <path
            d="M31 27 C31 25 49 25 49 27 L52 67 C52 72 47 75 40 75 C33 75 28 72 28 67 Z"
            fill="url(#batGrad)"
            stroke="#c2410c"
            strokeWidth="1.5"
          />
          {/* Ridge highlight */}
          <line x1="40" y1="28" x2="40" y2="71" stroke="#fff7ed" strokeWidth="2" strokeLinecap="round" opacity="0.7" />
        </g>
      )}
      {(variant === 'both' || variant === 'ball') && (
        <g transform={variant === 'both' ? 'translate(52, 50)' : 'translate(40, 40)'}>
          <circle r="15" fill="url(#ballGrad)" stroke="#9a3412" strokeWidth="1.2" />
          <path
            d="M-11 -10 Q0 0 11 10"
            fill="none"
            stroke="#ffffff"
            strokeWidth="2.2"
            strokeDasharray="3 2.5"
            strokeLinecap="round"
          />
          <ellipse cx="-5" cy="-5" rx="4.5" ry="2.5" transform="rotate(-30 -5 -5)" fill="#fff7ed" opacity="0.55" />
        </g>
      )}
      <defs>
        <linearGradient id="batGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fef3c7" />
          <stop offset="50%" stopColor="#fdba74" />
          <stop offset="100%" stopColor="#f97316" />
        </linearGradient>
        <radialGradient id="ballGrad" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#fde68a" />
          <stop offset="35%" stopColor="#fb923c" />
          <stop offset="75%" stopColor="#ea580c" />
          <stop offset="100%" stopColor="#9a3412" />
        </radialGradient>
      </defs>
    </svg>
  );
}

export function LoginPage({ onSuccess, sessionMessage, initialMode = 'login', onBack }: LoginPageProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(sessionMessage || null);
  const [loading, setLoading] = useState(false);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [bursts, setBursts] = useState<BurstItem[]>([]);
  const burstCounter = useRef(0);

  function spawnBurst(e: MouseEvent<HTMLDivElement>) {
    const id = ++burstCounter.current;
    const variants: ('both' | 'bat' | 'ball')[] = ['both', 'bat', 'ball'];
    const variant = variants[id % variants.length];
    const x = e.clientX;
    const y = e.clientY;
    setBursts((prev) => [...prev.slice(-8), { id, x, y, variant }]);
    window.setTimeout(() => {
      setBursts((prev) => prev.filter((item) => item.id !== id));
    }, 950);
  }

  function handleMouseMove(e: MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ x: -py * 8, y: px * 10 });
  }

  function handleMouseLeave() {
    setTilt({ x: 0, y: 0 });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Please enter your email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }
    if (mode === 'signup' && name.trim().length < 2) {
      setError('Display name must be at least 2 characters.');
      return;
    }

    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(cleanEmail, password)
          : await api.signup(cleanEmail, password, name.trim());

      if (!res.token || !res.user) {
        setError('Authentication failed. Please try again.');
        return;
      }

      saveAuth(res.token, res.user);
      onSuccess(res.user);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Cannot connect to the backend server. Please make sure the server is running.');
      }
    } finally {
      setLoading(false);
    }
  }

  function fillDemo(type: 'fan' | 'admin') {
    setMode('login');
    setError(null);
    if (type === 'admin') {
      setEmail('admin@krikbuzz.live');
      setPassword('admin123');
    } else {
      setEmail('fan@krikbuzz.live');
      setPassword('fan123');
    }
  }

  return (
    <div
      onClick={spawnBurst}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10"
    >
      {/* Creative 3D stadium pitch background lines + glowing orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-35"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 50%, rgba(249,115,22,0.18) 1px, transparent 1px), linear-gradient(rgba(251,146,60,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(251,146,60,0.08) 1px, transparent 1px)',
          backgroundSize: '28px 28px, 64px 64px, 64px 64px',
        }}
      />
      <div className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-orange-400/25 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -right-24 h-[28rem] w-[28rem] rounded-full bg-amber-300/30 blur-3xl" />

      {/* Decorative floating 3D bat & ball on the sides */}
      <div
        aria-hidden="true"
        className="animate-drift-slow pointer-events-none fixed left-6 top-1/4 hidden opacity-70 drop-shadow-[0_18px_30px_rgba(234,88,12,0.28)] lg:block"
      >
        <CricketBatBallSVG variant="bat" className="h-32 w-32" />
      </div>
      <div
        aria-hidden="true"
        className="animate-float-3d pointer-events-none fixed bottom-16 right-10 hidden opacity-80 drop-shadow-[0_18px_30px_rgba(234,88,12,0.3)] lg:block"
      >
        <CricketBatBallSVG variant="ball" className="h-28 w-28" />
      </div>

      {/* Interactive click bursts: Bat & Ball appear wherever user presses! */}
      {bursts.map((b) => (
        <div
          key={b.id}
          className="animate-bat-ball-pop pointer-events-none fixed z-50 drop-shadow-[0_12px_20px_rgba(234,88,12,0.35)]"
          style={{ left: b.x, top: b.y }}
        >
          <CricketBatBallSVG variant={b.variant} className="h-16 w-16" />
        </div>
      ))}

      {/* Main 3D tilted auth container */}
      <div className="perspective-1200 relative z-10 w-full max-w-md">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-white/90 px-3.5 py-1.5 text-xs font-bold text-orange-700 shadow-sm backdrop-blur transition hover:-translate-x-0.5 hover:bg-orange-50"
          >
            ← Back to Welcome
          </button>
        )}

        <div
          className="preserve-3d rounded-[2rem] border border-orange-200/90 bg-white/90 p-7 shadow-[0_30px_80px_-20px_rgba(234,88,12,0.28)] backdrop-blur-xl transition-transform duration-200 ease-out"
          style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` }}
        >
          {/* Brand header */}
          <div className="mb-5 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 shadow-xl shadow-orange-500/30">
              <CricketBatBallSVG variant="both" className="h-10 w-10" />
            </div>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
              Krikbuzz <span className="text-orange-600">Live</span>
            </h1>
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <Radio className="h-3.5 w-3.5 text-orange-500 animate-live-dot" aria-hidden="true" />
              Real-time cricket match centre • Tap anywhere for cricket magic
            </p>
          </div>

          {/* Mode Tabs */}
          <div role="tablist" aria-label="Authentication mode" className="grid grid-cols-2 rounded-xl bg-orange-50 p-1">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-lg py-2 text-xs font-bold transition ${
                mode === 'login'
                  ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-white shadow-sm shadow-orange-500/30'
                  : 'text-slate-600 hover:text-orange-700'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`rounded-lg py-2 text-xs font-bold transition ${
                mode === 'signup'
                  ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-white shadow-sm shadow-orange-500/30'
                  : 'text-slate-600 hover:text-orange-700'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
            {mode === 'signup' && (
              <div>
                <label htmlFor="login-name" className="block text-xs font-semibold text-slate-700">
                  Display Name
                </label>
                <div className="relative mt-1.5">
                  <UserIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-orange-500" aria-hidden="true" />
                  <input
                    id="login-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Virat Fan"
                    autoComplete="name"
                    className="w-full rounded-xl border border-orange-200 bg-orange-50/35 py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder-slate-400 focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700">
                Email Address
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-orange-500" aria-hidden="true" />
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="fan@krikbuzz.live"
                  autoComplete="email"
                  className="w-full rounded-xl border border-orange-200 bg-orange-50/35 py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder-slate-400 focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-orange-500" aria-hidden="true" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  className="w-full rounded-xl border border-orange-200 bg-orange-50/35 py-2.5 pl-10 pr-10 text-sm text-slate-900 placeholder-slate-400 focus:border-orange-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-orange-600"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 py-2.5 text-sm font-bold text-white shadow-lg shadow-orange-500/30 transition hover:-translate-y-0.5 hover:from-orange-600 hover:to-amber-600 focus:outline-none focus:ring-2 focus:ring-orange-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading
                ? mode === 'login'
                  ? 'Verifying with server...'
                  : 'Creating account...'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Create Account & Enter'}
            </button>
          </form>

          <div className="mt-5 border-t border-orange-100 pt-4">
            <p className="text-center text-[11px] font-medium text-slate-500">
              Quick fill demo credentials:
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => fillDemo('fan')}
                className="rounded-xl border border-orange-200 bg-orange-50/70 px-3 py-2 text-xs font-semibold text-orange-800 transition hover:border-orange-400 hover:bg-orange-100"
              >
                Demo Fan
              </button>
              <button
                type="button"
                onClick={() => fillDemo('admin')}
                className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 transition hover:border-amber-400 hover:bg-amber-100"
              >
                Demo Admin
              </button>
            </div>
          </div>
        </div>

        <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] font-medium text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
          Protected by backend JWT authentication
        </p>
      </div>
    </div>
  );
}
