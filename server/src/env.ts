import "dotenv/config";

export const env = {
  PORT: parseInt(process.env.PORT || "4000", 10),
  MONGODB_URI: process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/krikbuzz",
  MONGODB_AUTO_LOCAL: process.env.MONGODB_AUTO_LOCAL !== "false",
  MONGODB_DATA_DIR: process.env.MONGODB_DATA_DIR || "",
  JWT_SECRET: process.env.JWT_SECRET || "dev-secret-change-me",
  CLIENT_ORIGIN: process.env.CLIENT_ORIGIN || "http://localhost:3000",
  GROQ_API_KEY: process.env.GROQ_API_KEY || "",
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || "",
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY || "",
  AI_MODEL: process.env.AI_MODEL || "llama-3.1-8b-instant",
  ADMIN_EMAIL: process.env.ADMIN_EMAIL || "",
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || "",
  REDIS_URL: process.env.REDIS_URL || "",
  // SMTP for email OTP delivery. When unset, OTPs are logged to the console
  // and returned as devOtp so local signup works without an email provider.
  SMTP_HOST: process.env.SMTP_HOST || "",
  SMTP_PORT: parseInt(process.env.SMTP_PORT || "587", 10),
  SMTP_SECURE: process.env.SMTP_SECURE === "true",
  SMTP_USER: process.env.SMTP_USER || "",
  SMTP_PASS: process.env.SMTP_PASS || "",
  SMTP_REJECT_UNAUTHORIZED: process.env.SMTP_REJECT_UNAUTHORIZED !== "false",
  MAIL_FROM: process.env.MAIL_FROM || "",
};
