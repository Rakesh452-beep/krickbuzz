# Krikbuzz Live Architecture

Krikbuzz is a demo cricket match centre. A single Node.js service owns the shared match simulator and API; MongoDB is the durable source of match state. The client is a separate Next.js application. The simulator generates sample match events and is not connected to an official live-data provider.

## System diagram

```mermaid
flowchart LR
    Fan[Fan browser or mobile]
    Next[Next.js UI and PWA]
    State[MatchStateProvider]
    API[Express REST API]
    WS[WebSocket hub]
    Sim[Shared match simulator]
    DB[(MongoDB collections)]
    AI[Optional Gemini / Groq / OpenRouter]
    Email[Brevo HTTPS API or optional SMTP]
    Push[Web Push via VAPID]
    Redis[(Optional Redis pub/sub)]

    Fan --> Next
    Next --> State
    State -->|REST /api via Next rewrite| API
    State <-->|Direct WS /ws connection| WS
    API <--> DB
    Sim <--> DB
    Sim --> WS
    API --> AI
    Sim --> AI
    API --> Email
    API --> Push
    WS <-->|Optional event fan-out| Redis
```

In local development, Next.js listens on port `3000` and the API/WS server on port `4000`. The Next.js rewrite proxies `/api/*` requests to the API. WebSocket upgrades are not proxied by that rewrite, so the browser connects directly to the API's `/ws` endpoint. The Render Blueprint deploys the client and API as separate services and injects the API's public origin into the client at build time.

## Main components

- **Next.js client:** login/signup, match centre, predictions, chat, Ask AI, PWA installation, offline scorecard cache, push subscription, and in-app wicket notices.
- **Express API:** authentication, match and ball reads, predictions, leaderboard, chat/moderation, AI requests, push subscriptions, and admin-only simulation.
- **Simulator:** advances only the current shared match, persists each delivery, ends a completed chase/innings before progressing the series, and broadcasts the resulting event.
- **WebSocket hub:** sends a current snapshot, replays deliveries after the client's last sequence, and then streams new ball/chat events.
- **MongoDB:** stores shared match and user state. Unique indexes protect user email, per-match delivery sequence, prediction uniqueness, and push endpoint uniqueness.
- **Optional integrations:** LLM providers, Brevo/SMTP OTP delivery, Web Push, and Redis pub/sub.

## Data model

The database uses MongoDB collections with string UUID identifiers. Relations are stored as IDs; MongoDB does not enforce foreign keys, so the application validates the relevant references.

| Collection | Important fields | Relationship / invariant |
| --- | --- | --- |
| `users` | `email`, `passwordHash`, `name`, `role`, `createdAt` | Unique email; role is `fan` or `admin`. |
| `matches` | teams, venue, status, innings, score, target, batter/bowler state, timestamps | One record per match ID; simulator updates the shared match state. |
| `balls` | `matchId`, `seq`, innings/over/ball, runs, extras, wicket, players, score snapshot, commentary | Unique `(matchId, seq)`; replay is ordered by `seq`. |
| `predictions` | `matchId`, `userId`, innings, over, bucket, actual runs, points | Unique `(matchId, userId, innings, over)`; references a user and match. |
| `chatMessages` | `matchId`, `userId`, text, `createdAt` | References a match and fan; rate-limited and moderated on submission. |
| `otpCodes` | email, purpose, code, expiry, consumed state | Used for signup/login OTP; expiry and single-use checks are applied by the application. |
| `pushSubscriptions` | endpoint, `p256dh`, auth key, `createdAt` | Unique endpoint; subscription belongs to a browser/device. |

Indexes are created at server startup. In particular, the unique ball and prediction indexes make ordering and one-prediction-per-over rules database-enforced in addition to application checks.

## Match and event flow

1. The API connects to MongoDB, ensures the three configured series records exist, and resumes the active match.
2. The simulator writes each delivery and its score snapshot to MongoDB before broadcasting it.
3. A client connects to `/ws?matchId=<id>&since=<seq>`. The server sends a snapshot, replays stored events with a higher sequence, and streams subsequent events.
4. The client deduplicates by sequence and reconciles the visible scorecard with persisted delivery history after reconnect.
5. A successful chase, ten wickets, or the over limit ends a match before the next configured match begins.

## Design trade-offs and limits

- **One simulator owner:** the app is designed to run one API/simulator instance. Redis can fan out WebSocket events, but it is not a distributed simulator lock or leader-election mechanism; do not scale API instances without adding simulator coordination.
- **Database over process memory:** scores, balls, users, predictions, chat, OTPs, and subscriptions live in MongoDB so restarts can recover shared state. Redis is optional and is not the source of truth.
- **Direct WebSockets:** avoiding a WebSocket proxy keeps the Next.js app simple, but requires the client to know the API's HTTPS/WSS origin.
- **Grounded AI with deterministic answers:** optional LLMs classify or phrase requests, while the server computes cricket statistics from stored balls. This reduces invented score facts and keeps basic Ask AI behavior available without a provider key.
- **Provider privacy and cost:** configured providers receive the feature-specific input described in the README. Keys remain server-side; provider retention and billing are outside this app's control.
- **Email delivery:** Brevo's HTTPS API works on Render Free. SMTP remains available on hosts that allow outbound SMTP; Render Free blocks ports `25`, `465`, and `587`.
- **Free Render is a preview target:** free services may sleep and have ephemeral filesystems. The external MongoDB database and stable VAPID environment keys preserve durable state, but the in-memory simulator pauses while its service is asleep. Use an always-on server for continuously advancing matches.
- **No official score feed:** the simulator is intentionally a demo. Production live cricket scores would require a licensed data provider and a separate ingestion/integrity design.

## API contract

The public endpoint paths and WebSocket route are documented in the [README API table](./README.md#http-and-websocket-api). Keep those paths and request/response contracts stable for existing clients and tests.
