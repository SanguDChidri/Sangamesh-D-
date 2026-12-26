# Krikbuzz Live 🏏

A real-time, mobile-first cricket match centre built with **React + TypeScript + Tailwind CSS**, **Node.js + Express + WebSockets (`ws`)**, and **persistent SQLite (`node:sqlite`)**, with optional **Redis pub/sub** scaling (G1) and **Gemini / Groq / OpenRouter** AI integration (with strict grounded fallbacks so it runs out of the box with zero API keys).

## Features
- **M1 Auth & Roles**: Sign up and log in with Bearer JWT authentication. Public signups are always assigned `fan`; `admin` role is enforced server-side on `POST /api/matches/:id/simulate`.
- **M2 Live Feed & Accurate Scoreboard**: Every delivery is persisted with a strictly increasing `seq`. Scoreboard calculates runs, wickets, overs (legal balls only — wides/no-balls excluded), CRR, RRR, target, batters, and bowler figures to the ball.
- **M3 Realtime WebSocket Hub**: Broadcasts every delivery to connected fans at `/ws?matchId=<id>&since=<seq>`. Reconnecting clients send their last `seq` and receive every missed ball strictly in order before live deliveries resume.
- **M4 Over Predictions & Leaderboard**: Predict the next over's runs bucket (`0-5`, `6-10`, `11+`) before it starts. Locked once the first ball is bowled, one prediction per fan per over, scored automatically at over end (`10` exact, `3` adjacent) with a live leaderboard.
- **M5 Fan Chat**: Realtime match chat with a `5 messages / 10s` sliding-window rate limit (HTTP `429`) and AI moderation blocking abuse (HTTP `422`).
- **M6 AI Commentary & "Ask the Match"**:
  - One-line commentary generated asynchronously for every ball from ball data only (never blocks the live WebSocket broadcast).
  - "Ask the match" answers strictly from stored DB stats and refuses off-topic/unanswerable questions.
- **M7 Product Quality**: Responsive mobile-first UI, loading/empty/error states, keyboard & ARIA accessibility.
- **Good to have & Bonus**:
  - Optional Redis pub/sub (`REDIS_URL`) for scaling the WebSocket hub across multiple instances (**G1**).
  - AI innings summary with 3 highlights when an innings concludes (**G2**).
  - PWA manifest + service worker for offline scorecard viewing.
  - Browser push notifications for wickets.
  - Voice input for "Ask the match" (Web Speech API).

## Quick Start

```bash
# 1. Install dependencies
npm run install:all

# 2. Build the frontend
npm run build

# 3. Start the server (serves API + WebSocket + built UI + always-live demo simulator)
npm start
```

Open **http://localhost:3001** in your browser.

### Demo Accounts (seeded automatically)
- **Fan**: `fan@krikbuzz.live` / `fan123`
- **Admin**: `admin@krikbuzz.live` / `admin123`

### Development Mode
```bash
# Terminal 1 (API + WS on :3001)
npm run dev:server

# Terminal 2 (Vite dev server with proxy on :5173)
npm run dev:client
```

### Automated Tests
```bash
npm test
```

## Optional Environment Variables (`.env`)
Copy `.env.example` to `.env` to enable:
- `GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY` for live LLM commentary, Q&A, moderation, and innings summaries.
- `REDIS_URL` for multi-instance WebSocket pub/sub scaling.
- `JWT_SECRET`, `PORT`, `DB_PATH`, `SIMULATOR_INTERVAL_MS`.

## Feature Status

| Requirement | Status | Notes |
|-------------|--------|-------|
| **M1** Auth & roles (`fan` / `admin`) | Done | JWT Bearer auth, `bcryptjs`, public signup forced to `fan`, `/simulate` admin-only |
| **M2** Live feed & scoreboard | Done | Monotonic `seq`, legal-balls-only overs, CRR/RRR, target, strike rotation |
| **M3** Realtime WS + reconnect replay | Done | `/ws?matchId=<id>&since=<seq>`, buffered catch-up; 50/50 clients in `32ms` max |
| **M4** Predictions & leaderboard | Done | Lock on over start, unique per fan/over/cycle, `10`/`3`/`0` scoring |
| **M5** Fan chat, rate limit & moderation | Done | Realtime WS, `5 msg / 10s` (`429`), AI moderation (`422`) |
| **M6** AI commentary & Ask the Match | Done | Non-blocking 1-line commentary + strictly grounded Q&A with refusals |
| **M7** Product quality & UX | Done | 3D Welcome → 3D Login → White/Orange Match Centre, compact Over Explorer, ARIA |
| **G1** Redis pub/sub WS scaling | Done | Enabled automatically when `REDIS_URL` is configured |
| **G2** AI innings summary (3 highlights) | Done | Generated & cached when each innings concludes |
| **Bonus** PWA offline scorecard | Done | `manifest.json` + `sw.js` caching `/api/matches` |
| **Bonus** Wicket push notifications | Done | Browser Notification toggle in header |
| **Bonus** Voice "Ask the match" | Done | Web Speech API (`en-IN`) mic button in Ask AI |

## Architecture
See [ARCHITECTURE.md](ARCHITECTURE.md) for the system diagram, SQLite data model, reconnect catch-up protocol, AI grounding strategy, and 100k-fan scaling trade-offs.

## AI Usage Log
- **AI coding assistant** used to scaffold and iterate on backend modules (`server/`), React/TypeScript UI (`client/`), automated tests (`tests/`), and documentation (`README.md`, `ARCHITECTURE.md`).
- **Runtime AI features** (ball commentary, chat moderation, "Ask the Match" Q&A, innings summaries) use Gemini / Groq / OpenRouter when an API key is provided in `.env`, with strict data-grounded deterministic fallbacks so no stats are ever invented.
- All tests (`unit.test.js`, `api.test.js`, `load.test.js`) and production builds were executed and verified locally.

## API Contract
- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` → `{ token, user }`
- `POST /api/auth/login` `{ email, password }` → `{ token, user }`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>` → `{ balls: [...] }`
- `WS /ws?matchId=<id>&since=<seq>`
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }`
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` `{ text }`
- `POST /api/matches/:id/ask` `{ question }` → `{ answer }`
- `POST /api/matches/:id/simulate` (admin only)
