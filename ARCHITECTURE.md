# Krikbuzz Live — Architecture

## 1. High-Level System Diagram

```mermaid
flowchart LR
    subgraph Client["Web Client (React + TypeScript + Vite)"]
        W["3D Welcome Page"]
        L["3D Login / Signup"]
        D["Live Match Centre<br/>(Scoreboard, Momentum, Feed,<br/>Predictions, Chat, Ask AI)"]
        W --> L --> D
    end

    subgraph Server["Node.js + Express + ws Server"]
        REST["REST API (/api/*)<br/>Auth, Matches, Predictions,<br/>Chat, Ask, Admin Simulate"]
        WS["WebSocket Hub<br/>/ws?matchId=id&since=seq"]
        SIM["Ball Simulator<br/>(demo match every 2.5s)"]
        AI["AI Module<br/>(Gemini / Groq / OpenRouter<br/>+ grounded deterministic fallback)"]
    end

    subgraph Storage["Persistence & Scale"]
        DB[("SQLite (WAL mode)<br/>data/krikbuzz.db")]
        REDIS[("Redis Pub/Sub<br/>(Optional, G1 scaling)")]
    end

    D -- "HTTPS + Bearer JWT" --> REST
    D <-- "WebSocket (seq catch-up + live)" --> WS
    REST --> DB
    SIM --> DB
    SIM --> WS
    SIM -. "async setImmediate" .-> AI
    AI --> DB
    AI --> WS
    WS <-. "REDIS_URL" .-> REDIS
```

## 2. Data Model (SQLite — `data/krikbuzz.db`)

| Table | Purpose | Key Columns & Constraints |
|-------|---------|---------------------------|
| `users` | Auth & role-based access | `id` (PK), `email` (UNIQUE), `password_hash` (`bcryptjs`), `name`, `role` (`'fan' \| 'admin'`), `created_at` |
| `matches` | Match metadata & current state | `id` (PK), `title`, `team_a`, `team_b`, `overs_limit`, `status`, `batting_team`, `bowling_team`, `innings`, `target`, `current_cycle`, `result_text`, `is_demo` |
| `balls` | Append-only sequenced deliveries | `id` (PK), `match_id` (FK), `seq` (**strictly increasing**, `UNIQUE(match_id, seq)`), `cycle`, `innings`, `over_num`, `ball_in_over`, `legal_ball` (`0` for wide/no-ball), `batter`, `bowler`, `runs_off_bat`, `extras`, `extra_type`, `total_runs`, `is_wicket`, `wicket_type`, `dismissed_player`, `commentary` |
| `predictions` | One prediction per fan per over | `id` (PK), `match_id`, `cycle`, `user_id`, `innings`, `over_num`, `bucket` (`'0-5' \| '6-10' \| '11+'`), `status` (`'pending' \| 'scored'`), `actual_runs`, `points`, `UNIQUE(match_id, cycle, user_id, innings, over_num)` |
| `chat_messages` | Live moderated fan chat | `id` (PK), `match_id`, `user_id`, `user_name`, `text`, `created_at` |
| `innings_summaries` | Cached AI 3-highlight summaries (G2) | `id` (PK), `match_id`, `cycle`, `innings`, `batting_team`, `runs`, `wickets`, `overs`, `highlights_json`, `UNIQUE(match_id, cycle, innings)` |

## 3. Reconnect & Catch-Up Protocol (M3)

1. Every persisted delivery receives a monotonically increasing integer `seq` per match (never resets even when the `demo` match loops to a new `cycle`).
2. Clients track `lastSeqRef.current` in memory and reconnect automatically with exponential backoff to `/ws?matchId=<id>&since=<lastSeq>`.
3. On connect, `server/wsHub.js` marks the socket `_isSyncing = true` and **buffers any live broadcast frames** arriving during catch-up.
4. It queries `balls WHERE match_id = ? AND seq > since ORDER BY seq ASC` and sends every missed ball strictly in order, followed by a `connected` frame.
5. It then flushes buffered live messages while skipping any `seq <= lastSentSeq`, guaranteeing **zero missed balls, zero duplicates, and strict ordering**.

## 4. AI Grounding & Guardrails (M5, M6, G2)

- **Non-blocking commentary (M6a)**: Generated inside `setImmediate()` *after* the ball is broadcast over WebSocket. Only the single delivery's structured JSON is passed (low temperature `0.2`), then persisted and pushed via a `{"type": "commentary", "seq": ..., "commentary": "..."}` event.
- **"Ask the match" (M6b)**: All statistics (top scorer, wicket-taker, overs, run rate, fours, sixes, extras, over-by-over totals, last ball) are computed deterministically from SQLite in `getMatchStatsForAI()` *before* any AI call. Both the LLM prompt and the deterministic fallback refuse off-topic or future-prediction questions (weather, winner predictions, player trivia).
- **Chat moderation (M5)**: Runs after a `5 msg / 10s` per-user sliding-window rate limiter (`HTTP 429`). Abusive or harassing messages are rejected with `HTTP 422`.

## 5. Key Trade-offs & Scaling to 100,000 Fans

| Decision | Benefit | Trade-off | Upgrade at 100k Fans |
|----------|---------|-----------|----------------------|
| **Built-in `node:sqlite` (WAL)** | Zero external setup, ACID, fast local reads/writes | Single-writer file lock; not shared across multiple servers | Migrate to **Postgres** (primary + read replicas) |
| **Single-process WS + optional Redis pub/sub (`REDIS_URL`)** | Sub-50ms fan-out (tested: 50/50 clients avg `31ms`, max `32ms`) | One Node process hits CPU/RAM/FD limits at 100k sockets | Horizontal WS pods behind a load balancer using **Redis pub/sub** + serialize each ball JSON once |
| **In-memory chat rate limiter** | Fast sliding-window check with zero network hop | Per-instance state | Move counters to **Redis** (`INCR` + `EXPIRE` / Lua script) |
| **Catch-up from SQLite** | Exact durable replay across restarts | Reconnect storms after network blips hit DB | Serve recent `balls?since=` from a **Redis Stream** ring buffer |
| **Demo match `cycle` column** | Clean score resets while keeping `seq` monotonic forever | Requires cycle-scoped aggregation | Keep `seq` monotonic; archive old cycles asynchronously |
| **Optional LLM keys with grounded fallback** | Runs reliably with zero API key setup | Deterministic phrasing when no LLM key is configured | Configure `GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY` in production |
