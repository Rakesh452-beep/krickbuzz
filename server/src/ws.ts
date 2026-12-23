import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "http";
import { URL } from "url";
import { Redis } from "ioredis";
import { env } from "./env.js";
import { prisma } from "./db.js";

type Client = { ws: WebSocket; matchId: string; alive: boolean; replaying: boolean; buffer: string[] };

const clients = new Set<Client>();
const INSTANCE_ID = Math.random().toString(36).slice(2);
const CHANNEL = "krikbuzz:events";
const redis = env.REDIS_URL ? new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 }) : null;
if (redis) {
  redis.connect().catch(() => console.warn("[ws] Redis unavailable; running single-instance"));
  redis.on("error", () => {});
  redis.on("message", (_channel: string, raw: string) => {
    try {
      const msg = JSON.parse(raw);
      if (msg.instanceId === INSTANCE_ID) return; // local clients already got it
      deliverLocal(msg.matchId, msg.payload);
    } catch {}
  });
  redis.subscribe(CHANNEL).catch(() => {});
}

function publishRemote(matchId: string, payload: any) {
  if (!redis || redis.status !== "ready") return;
  redis.publish(CHANNEL, JSON.stringify({ instanceId: INSTANCE_ID, matchId, payload })).catch(() => {});
}

function deliverLocal(matchId: string, payload: any) {
  const msg = typeof payload === "string" ? payload : JSON.stringify(payload);
  for (const client of clients) {
    if (client.matchId === matchId && client.ws.readyState === WebSocket.OPEN) {
      if (client.replaying) client.buffer.push(msg);
      else client.ws.send(msg);
    }
  }
}

export function setupWebSocket(server: Server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    try {
      const url = new URL(req.url || "/", `http://${req.headers.host}`);
      if (url.pathname !== "/ws") {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req, url);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on("connection", async (ws: WebSocket, _req: any, url: URL) => {
    const matchId = url.searchParams.get("matchId") || "demo";
    const sinceParam = url.searchParams.get("since");
    const since = sinceParam !== null && sinceParam !== "" ? parseInt(sinceParam, 10) : -1;
    const client: Client = { ws, matchId, alive: true, replaying: true, buffer: [] };
    clients.add(client);

    ws.on("pong", () => { client.alive = true; });
    ws.on("close", () => { clients.delete(client); });
    ws.on("error", () => { clients.delete(client); });

    // Send missed balls in order before live ones
    try {
      const where: any = { matchId };
      if (!Number.isNaN(since)) where.seq = { gt: since };
      const missed = await prisma.ball.findMany({
        where,
        orderBy: { seq: "asc" },
      });
      for (const ball of missed) {
        if (ws.readyState !== WebSocket.OPEN) break;
        ws.send(JSON.stringify(ballToMessage(ball)));
      }
      // Send a snapshot/meta message so client knows replay is done (optional, harmless)
      if (ws.readyState === WebSocket.OPEN) {
        const match = await prisma.match.findUnique({ where: { id: matchId } });
        if (match) {
          ws.send(JSON.stringify({
            type: "snapshot",
            matchId,
            score: { runs: match.runs, wickets: match.wickets, ballsLegal: match.ballsLegal, innings: match.currentInnings },
          }));
        }
      }
      // Flush any live balls that arrived during replay (deduped by seq) before going live
      const replayedSeqs = new Set<number>();
      for (const b of missed) replayedSeqs.add(b.seq);
      for (const buffered of client.buffer) {
        try {
          const parsed = JSON.parse(buffered);
          if (parsed.type === "ball" && replayedSeqs.has(parsed.seq)) continue;
          if (parsed.type === "ball") replayedSeqs.add(parsed.seq);
        } catch {}
        if (ws.readyState === WebSocket.OPEN) ws.send(buffered);
      }
      client.buffer = [];
    } catch (err) {
      console.error("WS replay error", err);
    } finally {
      client.replaying = false;
      client.buffer = [];
    }
  });

  // Heartbeat
  const interval = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) { client.ws.terminate(); clients.delete(client); continue; }
      client.alive = false;
      try { client.ws.ping(); } catch { client.ws.terminate(); clients.delete(client); }
    }
  }, 30000);
  wss.on("close", () => clearInterval(interval));

  return wss;
}

export function ballToMessage(ball: any) {
  return {
    type: "ball",
    seq: ball.seq,
    matchId: ball.matchId,
    innings: ball.innings,
    over: ball.over,
    ballInOver: ball.ballInOver,
    isLegal: ball.isLegal,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType,
    wicket: ball.wicket,
    wicketType: ball.wicketType,
    batsman: ball.batsman,
    bowler: ball.bowler,
    striker: ball.striker ?? ball.batsman,
    nonStriker: ball.nonStriker ?? null,
    runsTotal: ball.runsTotal,
    wicketsTotal: ball.wicketsTotal,
    overLabel: ball.overLabel,
    commentary: ball.commentary ?? null,
    timestamp: ball.createdAt instanceof Date ? ball.createdAt.toISOString() : ball.createdAt,
  };
}

export function broadcastBall(matchId: string, ball: any) {
  const payload = ballToMessage(ball);
  deliverLocal(matchId, payload);
  publishRemote(matchId, payload);
}

export function broadcastMatchEvent(matchId: string, payload: any) {
  deliverLocal(matchId, payload);
  publishRemote(matchId, payload);
}
