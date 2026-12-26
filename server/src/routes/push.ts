import { Router } from "express";
import { z } from "zod";
import { store } from "../db.js";
import { publicKey } from "../push.js";
import { asyncRoute } from "../middleware.js";

export const pushRouter = Router();

pushRouter.get("/key", (_req, res) => {
  res.json({ publicKey: publicKey() });
});

const subSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

pushRouter.post("/subscribe", asyncRoute(async (req, res) => {
  const parsed = subSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid push subscription" });
  await store.push.save(parsed.data);
  return res.status(201).json({ ok: true });
}));

pushRouter.post("/unsubscribe", asyncRoute(async (req, res) => {
  const parsed = z.object({ endpoint: z.string().url() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid endpoint" });
  await store.push.remove(parsed.data.endpoint);
  return res.json({ ok: true });
}));
