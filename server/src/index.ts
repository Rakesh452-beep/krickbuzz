import express from "express";
import cors from "cors";
import http from "http";
import { env } from "./env.js";
import { prisma } from "./db.js";
import { hashPassword } from "./auth.js";
import { setupWebSocket } from "./ws.js";
import { ensureDemoMatch, startSimulator } from "./simulator.js";
import { authRouter } from "./routes/auth.js";
import { matchesRouter } from "./routes/matches.js";
import { predictionsRouter, getLeaderboard } from "./routes/predictions.js";
import { chatRouter } from "./routes/chat.js";
import { askRouter } from "./routes/ask.js";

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
app.get("/api/matches/:id/leaderboard", async (req, res) => {
  return res.json({ leaderboard: await getLeaderboard(req.params.id) });
});
app.use("/api/matches/:id/predictions", predictionsRouter);
app.use("/api/matches/:id/chat", chatRouter);
app.use("/api/matches/:id/ask", askRouter);

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

const server = http.createServer(app);
setupWebSocket(server);

async function main() {
  try {
    await prisma.$connect();
    await ensureDemoMatch();
    if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
      const email = env.ADMIN_EMAIL.toLowerCase();
      const existing = await prisma.user.findUnique({ where: { email } });
      if (!existing) {
        await prisma.user.create({
          data: { email, name: "Match Admin", role: "admin", passwordHash: await hashPassword(env.ADMIN_PASSWORD) },
        });
      }
    }
    startSimulator("demo", 3000);
  } catch (e) {
    console.warn("DB not ready at startup; API will start but DB-backed routes may fail until the database is available.", e);
  }
  server.listen(env.PORT, () => {
    console.log(`Krikbuzz server listening on port ${env.PORT}`);
  });
}

process.on("uncaughtException", (err) => {
  console.error("[fatal] uncaughtException:", err);
});
process.on("unhandledRejection", (err) => {
  console.error("[fatal] unhandledRejection:", err);
});

main();
