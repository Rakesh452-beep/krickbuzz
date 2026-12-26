# Krikbuzz Live

**A mobile-first cricket match centre for shared live scores, ball-by-ball updates, predictions, fan chat, and grounded AI answers.**

> Krikbuzz currently runs a shared, server-side match simulator. It is a demo application, not a feed from an official cricket data provider.

[Project repository](https://github.com/Rakesh452-beep/krickbuzz)

## Live deployment

- **Frontend:** [https://krickbuzz-web.onrender.com](https://krickbuzz-web.onrender.com)
- **Backend API:** [https://krickbuzz-fh7f.onrender.com](https://krickbuzz-fh7f.onrender.com)
- **Backend health:** [https://krickbuzz-fh7f.onrender.com/api/health](https://krickbuzz-fh7f.onrender.com/api/health)

The frontend and API run as separate Render services. Free-tier services may sleep after inactivity and need time to wake.

## Contents

- [Live deployment](#live-deployment)
- [Highlights](#highlights)
- [Feature screenshots](#feature-screenshots)
- [Architecture](#architecture)
- [Match and event flow](#match-and-event-flow)
- [Project structure](#project-structure)
- [Technology](#technology)
- [Run locally](#run-locally)
- [Configuration](#configuration)
- [Feature status](#feature-status)
- [Test logins](#test-logins)
- [AI usage log](#ai-usage-log)
- [HTTP and WebSocket API](#http-and-websocket-api)
- [Tests](#tests)

## Highlights

- Three shared matches (`demo`, `demo-2`, `demo-3`); only the active match advances.
- Live score, innings, player and bowler figures, and a sequenced ball-by-ball feed.
- WebSocket replay after reconnect, backed by persisted ball history.
- Ball-by-ball commentary and innings recaps, with optional AI-generated text and template fallbacks.
- Over-by-over run predictions, prediction locking, and a leaderboard.
- Fan accounts, optional email OTP, moderated chat, and rate limits.
- Ask AI answers based on recorded match facts, with voice questions and read-aloud responses.
- In-app wicket alerts and a Wickets-button badge, plus optional operating-system push alerts.
- PWA service worker and a local offline scorecard snapshot.
- Optional Redis pub/sub for WebSocket fan-out across server instances.

## Feature screenshots

These screenshots show the deployed app's wicket alert experience and voice interaction controls.

### Wicket notifications

The match centre shows an in-app wicket alert and count; the second image shows the corresponding browser push notification on Android.

![In-app wicket alert in the match centre](docs/proofs/wicket-alert-in-app.png)

![Krikbuzz wicket push notification on Android](docs/proofs/wicket-push-notification.png)

### Voice interaction

Ask AI supports spoken questions and reading responses aloud. The screenshot shows the voice input and read-aloud controls.

![Voice Ask AI and read-aloud controls](docs/proofs/voice-ask-read-aloud.png)

## Architecture

```mermaid
flowchart LR
    Fan[Fan on desktop or mobile]
    Browser[Next.js app and PWA]
    State[MatchStateProvider]

    subgraph Node["Node.js server · port 4000"]
        API[Express REST API]
        WS[WebSocket hub]
        Simulator[Shared match simulator]
    end

    DB[(MongoDB)]
    AI[Optional AI providers]
    Mail[Brevo HTTPS or optional SMTP]
    Push[Web Push · VAPID]
    Redis[(Optional Redis pub/sub)]

    Fan --> Browser
    Browser --> State
    State -->|REST · /api via Next.js rewrite| API
    State <-->|WebSocket · /ws| WS
    API <--> DB
    Simulator <--> DB
    Simulator --> WS
    API --> AI
    API --> Mail
    API --> Push
    WS <-->|multi-instance fan-out| Redis
```

The browser loads the Next.js interface on port `3000`. REST requests use the `/api` path and are proxied to the Node server. WebSocket upgrades connect directly to the Node server on port `4000`; Next.js rewrites do not proxy WebSockets.

### Match and event flow

1. The server loads the three configured match records from MongoDB and resumes the existing live match.
2. The simulator persists each delivery and broadcasts it to clients. The default interval is three seconds.
3. On connection, the client requests a match snapshot and opens `/ws?matchId=...&since=...`. The server replays persisted deliveries after that sequence, then streams new events.
4. The client deduplicates deliveries by sequence and rebuilds the scorecard from stored ball records.
5. When a wicket arrives, the page shows an in-app alert and button badge. OS push additionally requires browser permission and a push subscription on that device.
6. Match progression is sequential: a successful chase, ten wickets, or the over limit ends the match before the next match starts.

MongoDB stores users, matches, balls, predictions, chat messages, OTPs, and push subscriptions. A unique `(matchId, seq)` index protects ball ordering. Optional Redis is used only for event fan-out between multiple WebSocket server instances.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the detailed data model, event flow, and design trade-offs.

## Project structure

```text
krickbuzz/
├── client/
│   ├── public/
│   │   ├── images/                 # App photography
│   │   ├── icon.svg
│   │   ├── manifest.json           # Installable PWA metadata
│   │   └── sw.js                   # Offline shell and push notifications
│   ├── src/
│   │   ├── app/
│   │   │   ├── login/page.tsx      # Sign-in and account flows
│   │   │   ├── match-centre/page.tsx
│   │   │   ├── globals.css
│   │   │   ├── layout.tsx
│   │   │   └── page.tsx            # Intro page
│   │   ├── components/
│   │   │   └── MatchStateProvider.tsx
│   │   └── lib/
│   │       ├── api.ts              # REST, session, and WebSocket helpers
│   │       ├── ipl.ts              # Demo teams and presentation data
│   │       ├── pwa.ts              # Service worker and push helpers
│   │       └── types.ts
│   ├── next.config.mjs
│   ├── package.json
│   └── tailwind.config.ts
├── server/
│   ├── src/
│   │   ├── routes/                 # Auth, matches, predictions, chat, Ask AI, push
│   │   ├── ai.ts                   # Moderation and grounded match answers
│   │   ├── auth.ts                 # Password hashing and JWTs
│   │   ├── db.ts                   # MongoDB connection, indexes, and data access
│   │   ├── index.ts                # Express app and server startup
│   │   ├── llm.ts                  # Optional AI providers and deterministic answers
│   │   ├── mail.ts                 # Email OTP delivery
│   │   ├── middleware.ts           # Authentication and role checks
│   │   ├── push.ts                 # VAPID keys and Web Push delivery
│   │   ├── simulator.ts            # Shared three-match lifecycle
│   │   ├── utils.ts                # Score and prediction calculations
│   │   └── ws.ts                   # Replay, heartbeat, and event fan-out
│   ├── tests/
│   │   ├── ask.test.ts
│   │   ├── contract.test.ts
│   │   ├── mail.test.ts
│   │   └── simulator.test.ts
│   ├── .env.example
│   └── package.json
├── ARCHITECTURE.md
├── render.yaml
├── .gitignore
└── README.md
```

## Technology

| Area | Technology |
| --- | --- |
| Web app | Next.js 14, React 18, TypeScript, Tailwind CSS |
| API and live events | Node.js, Express, `ws` |
| Database | MongoDB Node.js driver |
| Authentication | JWT and bcrypt |
| Notifications | Service workers, Web Push, VAPID |
| AI | Optional Groq, OpenRouter, and Gemini; deterministic fact-based fallbacks |
| Optional scaling | Redis pub/sub for WebSocket fan-out |

## Run locally

**Requirements:** Node.js 20 or newer and npm. MongoDB can run locally or be provided by MongoDB Atlas.

### 1. Configure the server

From the repository root, create the server environment file:

```powershell
Copy-Item server\.env.example server\.env
```

The tracked [server/.env.example](./server/.env.example) is a placeholder-only template. Edit `server/.env` before starting. Set a private `JWT_SECRET`; configure `MONGODB_URI` if you use Atlas. The example enables a persistent local MongoDB fallback when the configured database is unavailable.

Start the API in a terminal:

```powershell
cd server
npm install
npm run dev
```

The API and WebSocket server use `http://localhost:4000` and `ws://localhost:4000/ws`.

### 2. Start the web app

In a second terminal:

```powershell
cd client
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

For production, run `npm run build` and then `npm start` in each package. The client uses `.next` for development and `.next-production` for production builds, so these can run without sharing a build cache.

## Configuration

### Server: `server/.env`

| Variable | Purpose |
| --- | --- |
| `PORT` | API and WebSocket port; defaults to `4000`. |
| `MONGODB_URI` | MongoDB connection string; defaults to local `krikbuzz`. |
| `MONGODB_AUTO_LOCAL` | Defaults to `true`; starts a persistent local MongoDB fallback if the configured database is unreachable. Set to `false` to disable the fallback and retry the configured database with backoff. |
| `MONGODB_DATA_DIR` | Optional path for local MongoDB data; by default it is stored in `server/.data/mongo`. |
| `JWT_SECRET` | Secret used to sign login tokens. Set a long, unique value. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Optional credentials used to provision an admin account. |
| `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY` | Optional AI provider keys. Without them, grounded deterministic answers are used. |
| `AI_MODEL`, `GEMINI_MODEL`, `GROQ_MODEL` | Optional model names for configured AI providers. |
| `BREVO_API_KEY` | Optional Brevo transactional-email API key. Uses HTTPS and is the recommended option on Render Free. |
| `MAIL_FROM` | Verified sender for OTP mail, for example `Krikbuzz Live <sender@example.com>`. Required with Brevo or SMTP. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Optional SMTP fallback for hosts that permit outbound SMTP. |
| `SMTP_REJECT_UNAUTHORIZED` | Keep TLS certificate verification enabled; set to `false` only for a deliberate local SMTP test. |
| `ALLOW_DEV_OTP` | Test-only switch for returning OTPs without SMTP. Keep disabled outside isolated testing. |
| `REDIS_URL` | Optional Redis connection for multi-instance WebSocket fan-out. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Optional Web Push VAPID configuration. If omitted, keys are generated in `server/.data/vapid.json`. |
| `GEMINI_VOICE_MODEL` | Optional Gemini model override for voice transcription. |

### Client: optional `client/.env.local`

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | API origin used by the `/api` rewrite. Defaults to `http://localhost:4000`. |
| `NEXT_PUBLIC_WS_ORIGIN` | WebSocket server origin, for example `wss://api.example.com`. For local development the client uses port `4000`. |

Keep `.env` files and generated key files private; do not commit credentials. For mobile or production push notifications, serve the site and API over HTTPS and enable notifications separately on each device. `localhost` on a phone refers to the phone itself, not the development computer.

## Deploy on Render

The root [`render.yaml`](./render.yaml) defines separate free-tier web services for the Next.js client and the Node API/WebSocket server. Connect the GitHub repository to Render and create a Blueprint from this file.

Before deploying, have a MongoDB Atlas connection string and a verified email sender ready. Render Free blocks outbound SMTP ports `25`, `465`, and `587`, so configure `BREVO_API_KEY` and `MAIL_FROM` to send OTPs through Brevo's HTTPS API. The Blueprint prompts for these values, `MONGODB_URI`, and the VAPID settings; enter them in Render and keep them private. It generates `JWT_SECRET` and wires the client API and WebSocket origins to the API service URL.

The current deployment links are listed above. Free web services can spin down after inactivity and take about a minute to wake. While the API is asleep, its in-memory simulator pauses; use this tier for a preview, not dependable continuous live matches. Match data remains in MongoDB Atlas. Stable VAPID keys are required so push subscriptions continue working across restarts. The Blueprint is configuration for creating the two services; it does not replace the deployed services.

## Feature status

Status snapshot: 2026-12-26. “Implemented” describes the repository; live availability can vary with the Render free tier.

| Feature | Status | Notes |
| --- | --- | --- |
| Match centre, scorecards, simulator, and sequential match lifecycle | Implemented | Simulated/demo match data; not an official cricket feed. |
| REST API and WebSocket updates/replay | Implemented | WebSocket connects directly to the API service. |
| Fan signup/login, predictions, leaderboard, and chat | Implemented | Email OTP delivery requires a verified sender and a configured Brevo API key or SMTP provider. |
| Ask AI, summaries, commentary, moderation, and voice | Implemented with optional providers | Deterministic or template fallbacks cover most features when keys are absent; Gemini is required for server-side voice transcription. Browser speech input and read-aloud use browser capabilities. |
| In-app wicket alerts and browser push | Implemented with setup requirements | Push needs HTTPS, permission, a device subscription, and stable VAPID keys. |
| PWA and offline scorecard snapshot | Implemented | Offline snapshots may be stale until the client reconnects. |
| Render deployment | Live | Frontend and backend URLs are listed above; the backend health endpoint returned `{"status":"ok"}` when checked. |
| Official live cricket data | Not integrated | Current matches are generated by the server-side demo simulator. |

## Test logins

There is no shared public demo account configured. Create a fan account through **Sign up** on a running instance. Do not configure a default admin account on a public deployment.

The API contract tests use these deliberately public, local-only fixtures against an isolated test database:

| Role | Email | Password | Use |
| --- | --- | --- | --- |
| Admin | `admin@krikbuzz.local` | `krikbuzz-admin-2026` | Contract tests that exercise the admin-only simulator endpoint. |
| Fan | Generated per test | `secret123` | Disposable fan accounts created by the contract tests. |

To make the local API provision the test admin, set matching `ADMIN_EMAIL` and `ADMIN_PASSWORD` values in `server/.env`. Keep the test server and database isolated, set `ALLOW_DEV_OTP=true` only for that test server, and never reuse these fixture credentials on Render or another public service. If you use different admin values, pass the same values to the test process.

## AI usage log

This project uses AI in two ways: optional runtime features and AI-assisted development. The application never sends provider keys to the browser.

| Runtime feature | Provider input | When a provider is called | Fallback |
| --- | --- | --- | --- |
| Ask the match | The question is sent for intent selection; the server computes the answer from stored ball facts. | Gemini or Groq, when configured. | Local intent rules and deterministic answers/refusals. |
| Voice question | Audio recording is sent to Gemini for transcription. | Only when a Gemini key is configured and server transcription is used. | Browser speech input; otherwise the endpoint reports transcription unavailable. |
| Commentary and innings recap | Ball facts and/or a match summary derived from stored deliveries. | Optional Gemini, Groq, or OpenRouter configuration, depending on the feature. | Template commentary and a deterministic recap. |
| Chat moderation | The submitted chat text is sent for optional moderation. | Only when a Gemini or Groq key is configured. | Local blocked-word checks. |

The app does not persist Ask AI prompts or voice recordings as separate records. Chat messages are stored as part of the chat feature; third-party provider retention is governed by that provider's terms. Without provider keys, no external AI service is called for these optional paths. AI assistance was also used during development and documentation; changes were reviewed and the focused tests/builds were run.

### Development activity

| Tool | Use | Verification |
| --- | --- | --- |
| GitHub Copilot in VS Code | Assisted with implementation, debugging, tests, and documentation. | Changes were reviewed; focused tests and client/server builds were run. |

## HTTP and WebSocket API

| Endpoint | Description |
| --- | --- |
| `GET /` | API service metadata and health-route reference. |
| `GET /api/health` | API health check. |
| `GET /api/matches` | The three shared series matches. |
| `GET /api/matches/:id` | Match metadata and current score. |
| `GET /api/matches/:id/balls?since=<seq>` | Persisted balls after a sequence number. |
| `WS /ws?matchId=<id>&since=<seq>` | Replay missed balls, then stream live events. |
| `POST /api/auth/signup`, `POST /api/auth/login` | Fan signup and password login. |
| `POST /api/auth/request-otp`, `POST /api/auth/verify-otp` | Email OTP account flows. |
| `POST /api/matches/:id/predictions` | Submit an authenticated over-runs prediction. |
| `GET /api/matches/:id/leaderboard` | Match prediction leaderboard. |
| `GET/POST /api/matches/:id/chat` | Read or send moderated fan chat. |
| `POST /api/matches/:id/ask` | Ask a question grounded in match data. |
| `POST /api/matches/:id/ask/voice` | Submit a voice recording or transcript. |
| `GET /api/push/key` | Get the Web Push public VAPID key. |
| `POST /api/push/subscribe`, `POST /api/push/unsubscribe` | Register or remove a device push subscription. |
| `POST /api/matches/:id/simulate` | Admin-only single-ball simulator action. |

Ball events include a monotonically increasing `seq` within each match. The client reconnects with its last sequence; the server sends missed events in order before resuming the live stream.

## Tests

Run the isolated unit tests without starting the API:

```powershell
cd server
node --import tsx --test tests/ask.test.ts tests/mail.test.ts tests/simulator.test.ts
```

The full contract suite (`npm test`) calls a running API, uses the `demo` match, exercises admin simulation, and mutates test data. Run it only against an isolated server/database; never point it at production or a shared deployment.

```powershell
cd server
npm test
```

Set `TEST_BASE` when the isolated API is not at `http://localhost:4000`. Configure matching test admin credentials on the API and test process, and set `ALLOW_DEV_OTP=true` only for the isolated test run. The contract tests cover authentication, match feeds, WebSocket replay, predictions, chat, and grounded answers.
