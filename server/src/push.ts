// Web Push for wicket alerts (VAPID). Keys are generated once and stored locally.
import * as webpush from "web-push";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { store } from "./db.js";

let ready = false;

function loadOrCreateKeys() {
  const envPublic = process.env.VAPID_PUBLIC_KEY;
  const envPrivate = process.env.VAPID_PRIVATE_KEY;
  if (envPublic && envPrivate) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@krikbuzz.local", envPublic, envPrivate);
    return envPublic;
  }
  const file = path.resolve(process.cwd(), ".data", "vapid.json");
  let keys: { publicKey: string; privateKey: string };
  if (existsSync(file)) {
    keys = JSON.parse(readFileSync(file, "utf8"));
  } else {
    keys = webpush.generateVAPIDKeys();
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(keys, null, 2));
  }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@krikbuzz.local", keys.publicKey, keys.privateKey);
  return keys.publicKey;
}

let publicKeyCache = "";

export function publicKey(): string {
  if (!publicKeyCache) {
    publicKeyCache = loadOrCreateKeys();
    ready = true;
  }
  return publicKeyCache;
}

export async function sendWicketPush(payload: {
  title: string;
  matchId: string;
  matchTitle: string;
  batsman: string;
  wicketType: string | null;
  score: string;
  overLabel: string;
  seq?: number;
}): Promise<void> {
  if (!ready) publicKey();
  let subs;
  try {
    subs = await store.push.all();
  } catch (e) {
    console.warn("[push] could not load subscriptions", e);
    return;
  }
  if (!subs.length) {
    console.warn("[push] wicket occurred, but no subscriptions are registered");
    return;
  }
  const body = JSON.stringify({
    title: payload.title,
    body: `${payload.batsman} ${payload.wicketType || "out"} · ${payload.score} (${payload.overLabel} ov) · ${payload.matchTitle}`,
    tag: `wicket-${payload.matchId}-${payload.seq ?? payload.overLabel}`,
    url: `/match-centre?match=${encodeURIComponent(payload.matchId)}`,
    vibrate: [200, 100, 200],
  });
  await Promise.all(subs.map(async (sub) => {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: sub.keys },
        body,
        { TTL: 60, urgency: "high" },
      );
    } catch (err: any) {
      if (err?.statusCode === 404 || err?.statusCode === 410) {
        await store.push.remove(sub.endpoint).catch(() => {});
      } else {
        console.warn("[push] delivery failed:", err?.message || err);
      }
    }
  }));
}
