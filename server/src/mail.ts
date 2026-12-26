import nodemailer from "nodemailer";
import { env } from "./env.js";

export type OtpEmailResult = {
  delivered: boolean;
  mode: "brevo" | "smtp";
};

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(env.MAIL_FROM && (env.BREVO_API_KEY || env.SMTP_HOST));
}

export async function sendOtpEmail(opts: {
  to: string;
  code: string;
  purpose: "signup" | "login";
  expiresMinutes: number;
}): Promise<OtpEmailResult> {
  const { to, code, purpose, expiresMinutes } = opts;
  if (!isEmailDeliveryConfigured()) {
    throw new Error("Email delivery is not configured (set BREVO_API_KEY and MAIL_FROM, or configure SMTP).");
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

  if (env.BREVO_API_KEY) {
    const sender = env.MAIL_FROM.trim().match(/^(.*?)\s*<([^<>]+)>$/);
    const senderEmail = (sender?.[2] || env.MAIL_FROM).trim();
    if (!senderEmail.includes("@")) {
      throw new Error("MAIL_FROM must contain a valid sender email address.");
    }

    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": env.BREVO_API_KEY,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        sender: {
          email: senderEmail,
          name: sender?.[1].trim() || "Krikbuzz Live",
        },
        to: [{ email: to }],
        subject,
        textContent: text,
        htmlContent: html,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      throw new Error(`Brevo email API returned HTTP ${response.status}.`);
    }

    console.log(`[otp] ${purpose} email delivered via Brevo`);
    return { delivered: true, mode: "brevo" };
  }

  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    tls: { rejectUnauthorized: env.SMTP_REJECT_UNAUTHORIZED },
  });

  await transporter.sendMail({ from: env.MAIL_FROM, to, subject, text, html });
  console.log(`[otp] ${purpose} email delivered via SMTP`);
  return { delivered: true, mode: "smtp" };
}
