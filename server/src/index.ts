import express from "express";
import cors from "cors";
import http from "http";
import { env } from "./env.js";
import { connectDb, disconnectDb, store } from "./db.js";
import { hashPassword } from "./auth.js";
import { asyncRoute } from "./middleware.js";
import { setupWebSocket } from "./ws.js";
import { ensureDemoMatch, MATCH_IDS, startSimulator } from "./simulator.js";
import { authRouter } from "./routes/auth.js";
import { matchesRouter } from "./routes/matches.js";
import { predictionsRouter, getLeaderboard } from "./routes/predictions.js";
import { chatRouter } from "./routes/chat.js";
import { askRouter } from "./routes/ask.js";
import { pushRouter } from "./routes/push.js";
import { publicKey } from "./push.js";

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "1mb" }));

app.get("/", (_req, res) => {
  res.json({
    name: "Krikbuzz Live API",
    status: "ok",
    ui: "http://localhost:3000",
    health: "/api/health",
  });
});

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

app.use("/api/auth", authRouter);
app.use("/api/matches", matchesRouter);
app.get("/api/matches/:id/leaderboard", asyncRoute(async (req, res) => {
  return res.json({ leaderboard: await getLeaderboard(req.params.id) });
}));
app.use("/api/matches/:id/predictions", predictionsRouter);
app.use("/api/matches/:id/chat", chatRouter);
app.use("/api/matches/:id/ask", askRouter);
app.use("/api/push", pushRouter);

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

const server = http.createServer(app);
setupWebSocket(server);

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(`Port ${env.PORT} is already in use; exiting this instance to avoid duplicate simulation.`);
  } else {
    console.error("[fatal] server error:", err);
  }
  process.exit(1);
});

async function connectWithRetry() {
  let attempt = 0;
  while (true) {
    attempt++;
    try {
      await connectDb();
      return;
    } catch (e: any) {
      const delayMs = Math.min(30_000, 1500 * 2 ** Math.min(attempt - 1, 5));
      console.error(`[db] connection attempt ${attempt} failed; retrying in ${delayMs}ms: ${e?.message || e}`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

async function main() {
  // Connect to Atlas before binding the HTTP port so no request ever sees an
  // uninitialized database and duplicate ball simulators cannot start.
  try {
    await connectWithRetry();
    for (const id of MATCH_IDS) await ensureDemoMatch(id, "upcoming");
    if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
      const email = env.ADMIN_EMAIL.toLowerCase();
      const existing = await store.users.findByEmail(email);
      if (!existing) {
        await store.users.create({
          email,
          name: "Match Admin",
          role: "admin",
          passwordHash: await hashPassword(env.ADMIN_PASSWORD),
        });
      }
    }
  } catch (e) {
    console.error("[fatal] could not connect to MongoDB; refusing to start with a broken database.", e);
    process.exit(1);
  }
  publicKey(); // generate/load VAPID keys once for wicket push alerts
  await new Promise<void>((resolve) => server.listen(env.PORT, resolve));
  console.log(`Krikbuzz server listening on port ${env.PORT}`);
  await startSimulator(3000);
}

process.on("uncaughtException", (err) => {
  console.error("[fatal] uncaughtException:", err);
});
process.on("unhandledRejection", (err) => {
  console.error("[fatal] unhandledRejection:", err);
});
process.on("SIGTERM", async () => {
  await disconnectDb();
  server.close();
  process.exit(0);
});

main();
