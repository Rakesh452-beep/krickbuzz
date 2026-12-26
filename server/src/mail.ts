import nodemailer from "nodemailer";
import { env } from "./env.js";

export type OtpEmailResult = {
  delivered: boolean;
  mode: "smtp";
};

export function isSmtpConfigured(): boolean {
  return Boolean(env.SMTP_HOST && env.MAIL_FROM);
}

export async function sendOtpEmail(opts: {
  to: string;
  code: string;
  purpose: "signup" | "login";
  expiresMinutes: number;
}): Promise<OtpEmailResult> {
  const { to, code, purpose, expiresMinutes } = opts;
  if (!isSmtpConfigured()) {
    throw new Error("SMTP is not configured on the server (set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM).");
  }

  const subject = purpose === "signup"
    ? "Your Krikbuzz Live sign-up code"
    : "Your Krikbuzz Live sign-in code";
  const text = [
    `Your Krikbuzz Live ${purpose} verification code is: ${code}`,
    `This code expires in ${expiresMinutes} minutes.`,
    "If you did not request this code, you can ignore this email.",
  ].join("\n");
  const html = `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1f1f1f">
      <h2 style="color:#93000B;margin:0 0 12px">Krikbuzz Live</h2>
      <p>Your ${purpose} verification code is:</p>
      <p style="font-size:32px;font-weight:700;letter-spacing:6px;color:#93000B;margin:16px 0">${code}</p>
      <p>This code expires in ${expiresMinutes} minutes. If you did not request it, you can ignore this email.</p>
    </div>
  `;

  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    tls: { rejectUnauthorized: env.SMTP_REJECT_UNAUTHORIZED },
  });

  await transporter.sendMail({ from: env.MAIL_FROM, to, subject, text, html });
  console.log(`[otp] ${purpose} code emailed to ${to}`);
  return { delivered: true, mode: "smtp" };
}
