import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware.js";
import { moderateChat } from "../ai.js";
import { broadcastMatchEvent } from "../ws.js";

export const chatRouter = Router({ mergeParams: true });

const RATE_LIMIT = 5;
const WINDOW_MS = 10_000;
const recent = new Map<string, number[]>();

const chatSchema = z.object({
  text: z.string().trim().min(1).max(300),
});

chatRouter.get("/", async (req, res) => {
  const matchId = String((req.params as Record<string, string>).id);
  const messages = await prisma.chatMessage.findMany({
    where: { matchId },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { user: { select: { name: true, role: true } } },
  });
  return res.json({ messages: messages.reverse().map(m => ({
    id: m.id, text: m.text, userId: m.userId, userName: m.user.name, role: m.user.role,
    createdAt: m.createdAt.toISOString(),
  })) });
});

chatRouter.post("/", requireAuth, async (req, res) => {
  const matchId = String((req.params as Record<string, string>).id);
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Text is required (max 300 chars)" });
  const user = req.user!;
  const text = parsed.data.text;

  // Rate limit: 5 messages per 10 seconds
  const key = `${matchId}:${user.userId}`;
  const now = Date.now();
  const arr = (recent.get(key) || []).filter(t => now - t < WINDOW_MS);
  if (arr.length >= RATE_LIMIT) {
    return res.status(429).json({ error: "Rate limit: max 5 messages per 10 seconds" });
  }

  // AI moderation first
  const mod = await moderateChat(text);
  if (!mod.allowed) {
    return res.status(422).json({ error: mod.reason || "Message blocked by moderation" });
  }

  arr.push(now);
  recent.set(key, arr);

  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) return res.status(404).json({ error: "Match not found" });

  const msg = await prisma.chatMessage.create({
    data: { matchId, userId: user.userId, text },
  });
  const shaped = {
    id: msg.id, text: msg.text, userId: msg.userId, userName: user.name, role: user.role,
    createdAt: msg.createdAt.toISOString(),
  };
  broadcastMatchEvent(matchId, { type: "chat", matchId, message: shaped });
  return res.status(201).json({ message: shaped });
});
