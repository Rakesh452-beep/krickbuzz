import { Router } from "express";
import { store, isDuplicateKey } from "../db.js";
import { hashPassword, verifyPassword, signToken } from "../auth.js";
import { sendOtpEmail, isEmailDeliveryConfigured } from "../mail.js";
import { asyncRoute } from "../middleware.js";
import { z } from "zod";
import crypto from "crypto";

export const authRouter = Router();

function publicUser(user: { _id: string; email: string; name: string; role: "fan" | "admin" }) {
  return { id: user._id, email: user.email, name: user.name, role: user.role };
}

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(50),
});

authRouter.post("/signup", asyncRoute(async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid input", details: parsed.error.flatten() });
  const { email, password, name } = parsed.data;
  const normalizedEmail = email.toLowerCase();
  const existing = await store.users.findByEmail(normalizedEmail);
  if (existing) return res.status(409).json({ error: "Email already registered" });
  const passwordHash = await hashPassword(password);
  // Public signups are always fans. Admin accounts are provisioned via ADMIN_EMAIL / ADMIN_PASSWORD on the server.
  const user = await store.users.create({ email: normalizedEmail, passwordHash, name, role: "fan" });
  const safeUser = publicUser(user);
  const token = signToken({ userId: safeUser.id, role: safeUser.role, email: safeUser.email, name: safeUser.name });
  return res.status(201).json({ token, user: safeUser });
}));

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post("/login", asyncRoute(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid input" });
  const { email, password } = parsed.data;
  const user = await store.users.findByEmail(email.toLowerCase());
  if (!user || !user.passwordHash) return res.status(401).json({ error: "Invalid credentials" });
  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) return res.status(401).json({ error: "Invalid credentials" });
  const safeUser = publicUser(user);
  const token = signToken({ userId: safeUser.id, role: safeUser.role, email: safeUser.email, name: safeUser.name });
  return res.json({ token, user: safeUser });
}));

// --- OTP auth (email + one-time code sent to mail) ---
const requestOtpSchema = z.object({
  email: z.string().email(),
  purpose: z.enum(["signup", "login"]),
  name: z.string().trim().min(1).max(50).optional(),
});

function makeOtp(): string {
  return String(crypto.randomInt(100000, 999999));
}

authRouter.post("/request-otp", async (req, res) => {
  const parsed = requestOtpSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter a valid email address." });
  const email = parsed.data.email.toLowerCase();
  const purpose = parsed.data.purpose;
  const name = parsed.data.name?.trim();

  const allowDevOtp = process.env.ALLOW_DEV_OTP === "true";
  const emailDeliveryConfigured = isEmailDeliveryConfigured();
  if (!emailDeliveryConfigured && !allowDevOtp) {
    return res.status(503).json({ error: "Email delivery is not configured yet. Please contact the admin to enable OTP emails." });
  }

  try {
    const existing = await store.users.findByEmail(email);
    if (purpose === "login" && !existing) {
      return res.status(404).json({ error: "No account found for this email. Please sign up first." });
    }
    if (purpose === "signup" && !name && !existing) {
      return res.status(400).json({ error: "Name is required to sign up." });
    }

    // Basic cooldown: avoid spamming OTPs (max 1 per 30s)
    const recent = await store.otps.findRecent(email, purpose, new Date(Date.now() - 30_000));
    if (recent) {
      return res.status(429).json({ error: "Please wait 30 seconds before requesting another OTP." });
    }

    const code = makeOtp();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await store.otps.invalidatePrevious(email, purpose);
    await store.otps.create({ email, code, purpose, name: name || null, expiresAt });

    const mail = emailDeliveryConfigured
      ? await sendOtpEmail({ to: email, code, purpose, expiresMinutes: 10 })
      : { delivered: false }; // only reachable in ALLOW_DEV_OTP test mode

    return res.json({
      ok: true,
      delivered: mail.delivered,
      message: existing && purpose === "signup"
        ? "OTP sent to your email. This email is already registered — verifying will sign you in."
        : "OTP sent to your email. Check your inbox and enter the 6-digit code to continue.",
      ...(allowDevOtp && !emailDeliveryConfigured ? { devOtp: code } : {}),
      expiresInSeconds: 600,
    });
  } catch (e: any) {
    console.error("request-otp error", e);
    return res.status(500).json({ error: "Could not send OTP. Check the email delivery settings or server database." });
  }
});

const verifyOtpSchema = z.object({
  email: z.string().email(),
  code: z.string().trim().min(4).max(8),
  purpose: z.enum(["signup", "login"]),
  name: z.string().trim().min(1).max(50).optional(),
});

authRouter.post("/verify-otp", async (req, res) => {
  const parsed = verifyOtpSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter the email and OTP code." });
  const email = parsed.data.email.toLowerCase();
  const code = parsed.data.code.trim();
  const purpose = parsed.data.purpose;
  const name = parsed.data.name?.trim();

  try {
    const otp = await store.otps.latestUnconsumed(email, purpose);
    if (!otp) return res.status(400).json({ error: "No OTP found. Request a new code." });
    if (otp.expiresAt.getTime() < Date.now()) return res.status(400).json({ error: "This OTP has expired. Request a new code." });
    if (otp.code !== code) return res.status(401).json({ error: "Incorrect OTP. Please try again." });

    // Atomically consume the code so it cannot be replayed.
    const consumed = await store.otps.consumeIfValid(otp._id);
    if (!consumed) return res.status(400).json({ error: "This OTP has expired or was already used. Request a new code." });

    let user = await store.users.findByEmail(email);
    if (!user) {
      if (purpose === "login") return res.status(404).json({ error: "No account found for this email. Please sign up first." });
      const finalName = name || otp.name;
      if (!finalName) return res.status(400).json({ error: "Name is required to create your account." });
      try {
        user = await store.users.create({ email, name: finalName, role: "fan", passwordHash: null });
      } catch (e) {
        if (isDuplicateKey(e)) {
          user = await store.users.findByEmail(email);
        } else throw e;
      }
    }
    if (!user) return res.status(500).json({ error: "Could not create account." });

    const safeUser = publicUser(user);
    const token = signToken({ userId: safeUser.id, role: safeUser.role, email: safeUser.email, name: safeUser.name });
    return res.json({ token, user: safeUser });
  } catch (e: any) {
    console.error("verify-otp error", e);
    return res.status(500).json({ error: "Could not verify OTP. Make sure the server database is running." });
  }
});
