import { MouseEvent, useState } from 'react';
import { ArrowRight, Bot, Radio, ShieldCheck, Target, Zap } from 'lucide-react';

interface WelcomePageProps {
  onEnter: (mode: 'login' | 'signup') => void;
}

export function WelcomePage({ onEnter }: WelcomePageProps) {
  const [tilt, setTilt] = useState({ x: 0, y: 0 });

  function handleMouseMove(e: MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ x: -py * 14, y: px * 16 });
  }

  function handleMouseLeave() {
    setTilt({ x: 0, y: 0 });
  }

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10"
    >
      {/* Ambient glowing stadium lights */}
      <div className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-orange-400/25 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -right-24 h-[28rem] w-[28rem] rounded-full bg-amber-300/30 blur-3xl" />
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-80 w-80 -translate-x-1/2 -translate-y-1/2 rounded-full bg-orange-200/35 blur-3xl" />

      {/* Main 3D tilted stage */}
      <div className="perspective-1200 relative w-full max-w-5xl">
        <div
          className="preserve-3d grid grid-cols-1 items-center gap-10 rounded-[2rem] border border-orange-200/90 bg-white/85 p-8 shadow-[0_30px_90px_-20px_rgba(234,88,12,0.22)] backdrop-blur-xl transition-transform duration-200 ease-out md:grid-cols-12 md:p-12"
          style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` }}
        >
          {/* Left: Hero copy + CTAs */}
          <div className="space-y-6 md:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3.5 py-1 text-xs font-bold text-orange-700 shadow-sm">
              <Radio className="h-3.5 w-3.5 text-orange-500 animate-live-dot" aria-hidden="true" />
              Welcome to Krikbuzz Live
            </div>

            <div>
              <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-5xl">
                Every Ball. Every Second.{' '}
                <span className="bg-gradient-to-r from-orange-600 via-orange-500 to-amber-500 bg-clip-text text-transparent">
                  Feel the Stadium.
                </span>
              </h1>
              <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-600 sm:text-base">
                India&apos;s real-time cricket match centre — live ball-by-ball updates in under a
                second, over predictions, AI-moderated fan chat, and grounded match Q&amp;A.
              </p>
            </div>

            {/* Feature pills */}
            <div className="flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-orange-100 bg-orange-50/70 px-3 py-1.5 text-xs font-semibold text-slate-800">
                <Zap className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
                Live WebSocket Sync
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-orange-100 bg-orange-50/70 px-3 py-1.5 text-xs font-semibold text-slate-800">
                <Target className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
                Over Predictions
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-orange-100 bg-orange-50/70 px-3 py-1.5 text-xs font-semibold text-slate-800">
                <Bot className="h-3.5 w-3.5 text-orange-500" aria-hidden="true" />
                Ask the Match AI
              </span>
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onEnter('login')}
                className="group inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-orange-500 to-orange-600 px-6 py-3 text-sm font-extrabold text-white shadow-xl shadow-orange-500/30 transition hover:-translate-y-0.5 hover:from-orange-600 hover:to-amber-600 focus:outline-none focus:ring-2 focus:ring-orange-400"
              >
                Sign In to Watch Live
                <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onEnter('signup')}
                className="inline-flex items-center gap-2 rounded-2xl border border-orange-300 bg-white px-6 py-3 text-sm font-bold text-orange-700 shadow-sm transition hover:-translate-y-0.5 hover:bg-orange-50 focus:outline-none focus:ring-2 focus:ring-orange-300"
              >
                Create Account
              </button>
            </div>
          </div>

          {/* Right: 3D Floating Cricket Ball + Orbiting Rings */}
          <div className="relative flex h-72 items-center justify-center md:col-span-5 md:h-80">
            <div className="preserve-3d relative flex h-64 w-64 items-center justify-center">
              {/* Outer 3D Orbit Ring */}
              <div
                aria-hidden="true"
                className="animate-orbit pointer-events-none absolute h-64 w-64 rounded-full border-2 border-orange-400/50 shadow-[0_0_20px_rgba(249,115,22,0.2)]"
              >
                <span className="absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full bg-orange-500 shadow-md shadow-orange-500/60" />
              </div>

              {/* Inner 3D Orbit Ring */}
              <div
                aria-hidden="true"
                className="animate-orbit-reverse pointer-events-none absolute h-52 w-52 rounded-full border border-dashed border-amber-500/60"
              >
                <span className="absolute -bottom-1.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-amber-400" />
              </div>

              {/* 3D Glossy Orange-Gold Cricket Ball */}
              <div
                aria-hidden="true"
                className="animate-float-3d relative flex h-36 w-36 items-center justify-center overflow-hidden rounded-full shadow-[0_22px_45px_rgba(234,88,12,0.45),inset_-16px_-18px_32px_rgba(124,45,18,0.45),inset_12px_12px_24px_rgba(255,237,213,0.65)]"
                style={{
                  background:
                    'radial-gradient(circle at 32% 28%, #fde68a 0%, #fb923c 28%, #ea580c 68%, #9a3412 100%)',
                }}
              >
                {/* White stitched cricket seam */}
                <div className="absolute h-44 w-10 rotate-[28deg] rounded-[50%] border-x-[3px] border-dashed border-white/85 shadow-inner" />
                {/* Specular highlight */}
                <div className="absolute left-5 top-4 h-8 w-12 -rotate-12 rounded-full bg-white/40 blur-[2px]" />
                {/* Subtle K mark */}
                <span className="relative z-10 font-mono text-2xl font-black tracking-tighter text-white drop-shadow-md">
                  K
                </span>
              </div>

              {/* Grounded pulsing shadow */}
              <div
                aria-hidden="true"
                className="animate-shadow-pulse pointer-events-none absolute bottom-4 h-5 w-32 rounded-full bg-orange-900/30 blur-md"
              />
            </div>

            {/* Floating live badge */}
            <div className="absolute bottom-2 right-2 rounded-2xl border border-orange-200 bg-white/95 px-3 py-2 shadow-lg shadow-orange-500/15">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-orange-500 animate-live-dot" />
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-orange-600">
                    Demo Match Live
                  </p>
                  <p className="text-[11px] font-bold text-slate-800">Every 2.5s real ball</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer badge */}
        <p className="mt-5 flex items-center justify-center gap-1.5 text-xs font-medium text-slate-500">
          <ShieldCheck className="h-4 w-4 text-orange-500" aria-hidden="true" />
          Step 1 of 3 • Welcome → Sign In → Live Match Centre
        </p>
      </div>
    </div>
  );
}
