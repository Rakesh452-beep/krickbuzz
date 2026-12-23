# KRIKBUZZ LIVE

A mobile-first real-time cricket match centre: sequenced ball-by-ball feed, WebSocket fan-out with reconnect replay, over predictions and leaderboard, rate-limited AI-moderated fan chat, grounded AI commentary and "Ask the Match".

## Design system

- **Palette:** `#000000` (black surfaces), `#FF4600` (single saturated accent), `#7E8187` (muted grey).
- **Typography:** `KB volksans` single sans-serif family (with metric-compatible Clash Display / Barlow Condensed fallbacks when the licensed font file is not installed locally).
- **Direction:** dark cinematic surfaces, oversized uppercase typography, sharp rectangular geometry, orange hover/active transitions — inspired by Kickbase.

## Stack

- **Client:** Next.js 14 (React + TypeScript), PWA service worker for offline scorecard.
- **Server:** Node.js + Express + TypeScript, native `ws` WebSocket hub, optional Redis pub/sub for multi-instance fan-out.
- **Storage:** PostgreSQL + Prisma.
- **AI:** Groq / OpenRouter / Gemini (optional key). Deterministic, fact-checked fallbacks when no key is configured.

## Setup (local)

```bash
# 1. Postgres
createdb krikbuzz
cp server/.env.example server/.env   # set DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD

# 2. Server
cd server
npm install
npx prisma migrate deploy
npm run build
npm start                            # http://localhost:4000, ws://localhost:4000/ws

# 3. Client
cd ../client
npm install
npm run build
npm start                            # http://localhost:3000
```

Set `NEXT_PUBLIC_WS_ORIGIN` (e.g. `wss://api.yourdomain.com`) for the client in production, and `NEXT_PUBLIC_API_URL` to the API base URL.

## Required contract

| Endpoint | Notes |
| --- | --- |
| `GET /api/health` | `{ "status": "ok" }` |
| `POST /api/auth/signup` | `{email,password,name}` → `{token,user}` (role `fan`) |
| `POST /api/auth/login` | `{email,password}` → `{token,user}` |
| `GET /api/matches` | list of matches including `demo` |
| `GET /api/matches/:id/balls?since=<seq>` | `{ "balls": [...] }` ordered by `seq` |
| `WS /ws?matchId=<id>&since=<seq>` | replay of `seq > since`, then live; every ball is `{ "type": "ball", "seq": <int>, ... }` |
| `POST /api/matches/:id/predictions` | `{innings,over,bucket}` with bucket `0-5`, `6-10`, `11+`; Bearer auth |
| `GET /api/matches/:id/leaderboard` | ranked fans by points |
| `POST /api/matches/:id/chat` | `{text}`; 5 msgs / 10s, AI moderation → 422 on abuse |
| `POST /api/matches/:id/ask` | `{question}` → `{ "answer": "..." }` |
| `POST /api/matches/:id/simulate` | **admin only**; advances the ball simulator by one ball |

The demo simulator generates a ball every 3 seconds for match `demo`, stores it with a monotonically increasing `seq`, updates the scoreboard, broadcasts it to all WebSocket clients, and loops forever by starting a new innings when an innings completes.

## Tests

```bash
cd server
npm test
```

Contract tests cover health, auth/roles, admin simulate, sequenced balls/replay, 50-client WebSocket fan-out under 1s, reconnect replay ordering, prediction locking and scoring, chat rate limit and moderation, and grounded AI answers/refusal.

## Walkthrough notes

**How a reconnecting fan gets missed balls:** every ball is persisted with a unique monotonically increasing `(matchId, seq)`. On WebSocket connect, the server queries `WHERE matchId = ? AND seq > since ORDER BY seq ASC`, sends those balls first, buffers any live balls that arrive during the replay query, flushes them deduplicated by `seq`, and then streams live. The client tracks `lastSeq` and dedupes/in-order applies messages.

**How AI is stopped from inventing stats:** commentary is generated from a structured ball-facts JSON with a number guardrail (any generated number not present in the facts triggers a deterministic fallback) and runs asynchronously so it never blocks the live feed. "Ask the Match" routes intents to deterministic aggregations over stored balls, and the LLM fallback receives only a computed-facts JSON plus an explicit refusal instruction and number guardrail.

**What breaks first at 100,000 fans:** single-node WebSocket connection limits, broadcast CPU/memory, and DB write/read contention. Mitigations: horizontal WS hubs with Redis pub/sub (`REDIS_URL`), backpressure/batching, connection load balancing, read replicas/caching for scoreboard and leaderboard, and async queues for AI commentary and moderation.
