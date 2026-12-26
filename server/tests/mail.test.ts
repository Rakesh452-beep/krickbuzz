import { test } from "node:test";
import assert from "node:assert/strict";
import { env } from "../src/env.js";
import { isEmailDeliveryConfigured, sendOtpEmail } from "../src/mail.js";

test("email delivery can use Brevo without SMTP", () => {
  const previous = {
    apiKey: env.BREVO_API_KEY,
    from: env.MAIL_FROM,
    host: env.SMTP_HOST,
  };

  try {
    env.BREVO_API_KEY = "";
    env.MAIL_FROM = "";
    env.SMTP_HOST = "";
    assert.equal(isEmailDeliveryConfigured(), false);

    env.BREVO_API_KEY = "test-api-key";
    env.MAIL_FROM = "Krikbuzz Live <sender@example.com>";
    assert.equal(isEmailDeliveryConfigured(), true);
  } finally {
    env.BREVO_API_KEY = previous.apiKey;
    env.MAIL_FROM = previous.from;
    env.SMTP_HOST = previous.host;
  }
});

test("OTP emails use Brevo HTTPS when its API key is configured", async () => {
  const previous = {
    apiKey: env.BREVO_API_KEY,
    from: env.MAIL_FROM,
    host: env.SMTP_HOST,
    fetch: globalThis.fetch,
  };
  let requestUrl = "";
  let requestInit: RequestInit | undefined;

  try {
    env.BREVO_API_KEY = "test-api-key";
    env.MAIL_FROM = "Krikbuzz Live <sender@example.com>";
    env.SMTP_HOST = "smtp.example.com";
    globalThis.fetch = async (input, init) => {
      requestUrl = String(input);
      requestInit = init;
      return new Response(null, { status: 201 });
    };

    const result = await sendOtpEmail({
      to: "fan@example.com",
      code: "123456",
      purpose: "signup",
      expiresMinutes: 10,
    });

    assert.equal(result.mode, "brevo");
    assert.equal(requestUrl, "https://api.brevo.com/v3/smtp/email");
    assert.equal(new Headers(requestInit?.headers).get("api-key"), "test-api-key");
    const body = JSON.parse(String(requestInit?.body));
    assert.deepEqual(body.sender, { email: "sender@example.com", name: "Krikbuzz Live" });
    assert.deepEqual(body.to, [{ email: "fan@example.com" }]);
    assert.equal(body.subject, "Your Krikbuzz Live sign-up code");
    assert.match(body.textContent, /123456/);
  } finally {
    globalThis.fetch = previous.fetch;
    env.BREVO_API_KEY = previous.apiKey;
    env.MAIL_FROM = previous.from;
    env.SMTP_HOST = previous.host;
  }
});
