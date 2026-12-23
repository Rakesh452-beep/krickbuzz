import { Router } from "express";
import { prisma } from "../db.js";
import { hashPassword, verifyPassword, signToken } from "../auth.js";
import { z } from "zod";

export const authRouter = Router();

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(50),
});

authRouter.post("/signup", async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
  const { email, password, name } = parsed.data;
  const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (existing) return res.status(409).json({ error: "Email already registered" });
  const passwordHash = await hashPassword(password);
  // Public signups are always fans. Admin accounts are provisioned via ADMIN_EMAIL / ADMIN_PASSWORD on the server.
  const user = await prisma.user.create({ data: { email: email.toLowerCase(), passwordHash, name, role: "fan" } });
  const token = signToken({ userId: user.id, role: user.role, email: user.email, name: user.name });
  return res.status(201).json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role } });
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid input" });
  const { email, password } = parsed.data;
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user) return res.status(401).json({ error: "Invalid credentials" });
  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) return res.status(401).json({ error: "Invalid credentials" });
  const token = signToken({ userId: user.id, role: user.role, email: user.email, name: user.name });
  return res.json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role } });
});
