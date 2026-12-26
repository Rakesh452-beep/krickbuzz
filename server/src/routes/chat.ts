import { Router } from "express";
import { z } from "zod";
import { store, toPublic } from "../db.js";
import { requireAuth, asyncRoute } from "../middleware.js";
import { moderate } from "../llm.js";
import { broadcastMatchEvent } from "../ws.js";

export const chatRouter = Router({ mergeParams: true });

const RATE_LIMIT = 5;
const WINDOW_MS = 10_000;
const recent = new Map<string, number[]>();

const chatSchema = z.object({
  text: z.string().trim().min(1).max(300),
});

chatRouter.get("/", asyncRoute(async (req, res) => {
  const matchId = String((req.params as Record<string, string>).id);
  const messages = await store.chat.recent(matchId, 50);
  return res.json({ messages: messages.map(m => ({
    id: m._id, text: m.text, userId: m.userId, userName: m.userName, role: m.role,
    createdAt: m.createdAt.toISOString(),
  })) });
}));

chatRouter.post("/", requireAuth, asyncRoute(async (req, res) => {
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

  // Instant word-list + batched LLM moderation
  const allowed = await moderate(text);
  if (!allowed) {
    return res.status(422).json({ error: "Message blocked by moderation." });
  }

  arr.push(now);
  recent.set(key, arr);

  const match = await store.matches.findById(matchId);
  if (!match) return res.status(404).json({ error: "Match not found" });

  const msg = await store.chat.create({ matchId, userId: user.userId, text });
  const shaped = {
    ...toPublic(msg), userName: user.name, role: user.role,
  };
  broadcastMatchEvent(matchId, { type: "chat", matchId, message: shaped });
  return res.status(201).json({ message: shaped });
}));
