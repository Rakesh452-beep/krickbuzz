import { test } from "node:test";
import assert from "node:assert/strict";
import WebSocket from "ws";
import { bucketForRuns, pointsForPrediction, runRate, overLabel } from "../src/utils.js";

// Contract tests exercise OTP flows without an SMTP server.
process.env.ALLOW_DEV_OTP = "true";

const BASE = process.env.TEST_BASE || "http://localhost:4000";
const WS_BASE = BASE.replace(/^http/, "ws");
const MATCH_ID = "demo";

async function req(path: string, opts: { method?: string; body?: any; token?: string } = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${BASE}${path}`, { method: opts.method || "GET", headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function login(email: string, password: string) {
  const r = await req("/api/auth/login", { method: "POST", body: { email, password } });
  assert.equal(r.status, 200, `login failed for ${email}: ${JSON.stringify(r.data)}`);
  return r.data;
}

test("health and matches contract", async () => {
  const h = await req("/api/health");
  assert.equal(h.status, 200);
  assert.deepEqual(h.data, { status: "ok" });
  const m = await req("/api/matches");
  assert.equal(m.status, 200);
  assert.ok(Array.isArray(m.data.matches));
  assert.ok(m.data.matches.some((x: any) => x.id === MATCH_ID));
});

test("auth roles enforced + admin simulate", async () => {
  const email = `testfan_${Date.now()}@krikbuzz.test`;
  const su = await req("/api/auth/signup", { method: "POST", body: { email, password: "secret123", name: "Test Fan" } });
  assert.equal(su.status, 201);
  assert.equal(su.data.user.role, "fan");
  assert.ok(su.data.token);

  const bad = await req("/api/auth/login", { method: "POST", body: { email, password: "wrong" } });
  assert.equal(bad.status, 401);

  const fanSim = await req(`/api/matches/${MATCH_ID}/simulate`, { method: "POST", token: su.data.token });
  assert.equal(fanSim.status, 403);

  const admin = await login(process.env.ADMIN_EMAIL || "admin@krikbuzz.local", process.env.ADMIN_PASSWORD || "krikbuzz-admin-2026");
  assert.equal(admin.user.role, "admin");
  const adminSim = await req(`/api/matches/${MATCH_ID}/simulate`, { method: "POST", token: admin.token });
  assert.equal(adminSim.status, 200);
  assert.equal(adminSim.data.ball.type, "ball");
  assert.equal(typeof adminSim.data.ball.seq, "number");
});

test("email OTP signup, verification and single-use code", async () => {
  const email = `otp_${Date.now()}@krikbuzz.test`;
  const reqOtp = await req("/api/auth/request-otp", {
    method: "POST",
    body: { email, purpose: "signup", name: "OTP Fan" },
  });
  assert.equal(reqOtp.status, 200, JSON.stringify(reqOtp.data));
  assert.equal(reqOtp.data.ok, true);
  assert.ok(reqOtp.data.devOtp && /^\d{6}$/.test(reqOtp.data.devOtp), "local OTP must be generated");

  const wrong = await req("/api/auth/verify-otp", {
    method: "POST",
    body: { email, code: "000000", purpose: "signup" },
  });
  assert.equal(wrong.status, 401);

  const verified = await req("/api/auth/verify-otp", {
    method: "POST",
    body: { email, code: reqOtp.data.devOtp, purpose: "signup", name: "OTP Fan" },
  });
  assert.equal(verified.status, 200, JSON.stringify(verified.data));
  assert.equal(verified.data.user.role, "fan");
  assert.equal(verified.data.user.email, email);
  assert.ok(verified.data.token);
  assert.equal(verified.data.user.passwordHash, undefined);

  // Code cannot be reused
  const replay = await req("/api/auth/verify-otp", {
    method: "POST",
    body: { email, code: reqOtp.data.devOtp, purpose: "signup" },
  });
  assert.equal(replay.status, 400);

  // OTP login for the same account works
  const reqLogin = await req("/api/auth/request-otp", { method: "POST", body: { email, purpose: "login" } });
  assert.equal(reqLogin.status, 200);
  const loginOtp = await req("/api/auth/verify-otp", {
    method: "POST",
    body: { email, code: reqLogin.data.devOtp, purpose: "login" },
  });
  assert.equal(loginOtp.status, 200);
  assert.equal(loginOtp.data.user.id, verified.data.user.id);
});

test("balls since sequence + scorecard integrity", async () => {
  const all = await req(`/api/matches/${MATCH_ID}/balls?since=0`);
  assert.equal(all.status, 200);
  const balls = all.data.balls;
  assert.ok(balls.length > 0);
  for (let i = 0; i < balls.length; i++) {
    if (i > 0) assert.ok(balls[i].seq > balls[i - 1].seq, "seq must be strictly increasing");
    assert.equal(balls[i].type, "ball");
  }
  const half = balls[Math.floor(balls.length / 2)].seq;
  const partial = await req(`/api/matches/${MATCH_ID}/balls?since=${half}`);
  assert.equal(partial.status, 200);
  assert.ok(partial.data.balls.every((b: any) => b.seq > half));
  // recompute score from balls in the last ball's innings
  const last = balls[balls.length - 1];
  const inningBalls = balls.filter((b: any) => b.innings === last.innings);
  const runs = inningBalls.reduce((s: number, b: any) => s + b.runsOffBat + b.extras, 0);
  const wickets = inningBalls.reduce((s: number, b: any) => s + (b.wicket ? 1 : 0), 0);
  const legal = inningBalls.filter((b: any) => b.isLegal).length;
  assert.equal(last.runsTotal, runs);
  assert.equal(last.wicketsTotal, wickets);
  assert.equal(last.overLabel, overLabel(legal));
});

test("WebSocket 50 clients fan-out < 1s and reconnect replay", async () => {
  const before = await req(`/api/matches/${MATCH_ID}/balls?since=0`);
  const lastSeq = before.data.balls.length ? before.data.balls[before.data.balls.length - 1].seq : 0;
  const N = 50;
  const sockets: WebSocket[] = [];
  const received: number[][] = Array.from({ length: N }, () => []);

  await Promise.all(Array.from({ length: N }, (_, i) => new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws?matchId=${MATCH_ID}&since=${lastSeq}`);
    sockets.push(ws);
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === "ball") received[i].push(msg.seq);
    });
    ws.on("open", () => resolve());
    ws.on("error", reject);
  })));

  // wait for the next live ball
  const admin = await login(process.env.ADMIN_EMAIL || "admin@krikbuzz.local", process.env.ADMIN_PASSWORD || "krikbuzz-admin-2026");
  const sim = await req(`/api/matches/${MATCH_ID}/simulate`, { method: "POST", token: admin.token });
  const expectedSeq = sim.data.ball.seq;
  // Fan-out latency starts once the ball is persisted and broadcast by the server,
  // not while waiting on the remote database write inside /simulate.
  const t0 = Date.now();

  await new Promise<void>((resolve, reject) => {
    const deadline = Date.now() + 1000;
    const check = () => {
      if (received.every(arr => arr.includes(expectedSeq))) return resolve();
      if (Date.now() > deadline) return reject(new Error(`fan-out timeout: ${received.filter(a => !a.includes(expectedSeq)).length} clients missed seq ${expectedSeq}`));
      setTimeout(check, 20);
    };
    check();
  });
  assert.ok(Date.now() - t0 < 1000, "fan-out exceeded 1s");
  for (const ws of sockets) ws.close();

  // Reconnect replay with since = expectedSeq - 1 should receive expectedSeq + later balls in order
  const replaySeqs: number[] = [];
  await new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws?matchId=${MATCH_ID}&since=${expectedSeq - 1}`);
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === "ball") replaySeqs.push(msg.seq);
      if (msg.type === "snapshot") { ws.close(); resolve(); }
    });
    ws.on("error", reject);
    setTimeout(() => reject(new Error("replay timeout")), 3000);
  });
  assert.ok(replaySeqs.length >= 1);
  assert.equal(replaySeqs[0], expectedSeq, "first replayed ball must be since+1");
  for (let i = 1; i < replaySeqs.length; i++) assert.ok(replaySeqs[i] > replaySeqs[i - 1], "replay must be ordered");
});

test("predictions locking, one per fan per over, scoring and leaderboard", async () => {
  const fan = await req("/api/auth/signup", { method: "POST", body: { email: `pred_${Date.now()}@krikbuzz.test`, password: "secret123", name: "Predictor" } });
  const token = fan.data.token;
  const m = (await req(`/api/matches/${MATCH_ID}`)).data.match;
  const innings = m.currentInnings;
  const currentOver = Math.floor(m.score.ballsLegal / 6);
  const isOpen = m.score.ballsLegal % 6 === 0;

  if (isOpen) {
    const p = await req(`/api/matches/${MATCH_ID}/predictions`, { method: "POST", body: { innings, over: currentOver, bucket: "6-10" }, token });
    assert.equal(p.status, 201, JSON.stringify(p.data));
    const dup = await req(`/api/matches/${MATCH_ID}/predictions`, { method: "POST", body: { innings, over: currentOver, bucket: "0-5" }, token });
    assert.equal(dup.status, 409);
    const badBucket = await req(`/api/matches/${MATCH_ID}/predictions`, { method: "POST", body: { innings, over: currentOver + 3, bucket: "99" }, token });
    assert.equal(badBucket.status, 400);
  } else {
    const locked = await req(`/api/matches/${MATCH_ID}/predictions`, { method: "POST", body: { innings, over: currentOver, bucket: "6-10" }, token });
    assert.equal(locked.status, 409);
  }
  const lb = await req(`/api/matches/${MATCH_ID}/leaderboard`);
  assert.equal(lb.status, 200);
  assert.ok(Array.isArray(lb.data.leaderboard));
});

test("chat rate limit (5/10s), moderation 422 and websocket broadcast", async () => {
  const fan = await req("/api/auth/signup", { method: "POST", body: { email: `chat_${Date.now()}@krikbuzz.test`, password: "secret123", name: "Chatter" } });
  const token = fan.data.token;
  const abusive = await req(`/api/matches/${MATCH_ID}/chat`, { method: "POST", body: { text: "you are a fucking idiot" }, token });
  assert.equal(abusive.status, 422, JSON.stringify(abusive.data));

  const wsMsg: any[] = [];
  const ws = new WebSocket(`${WS_BASE}/ws?matchId=${MATCH_ID}&since=999999`);
  ws.on("message", raw => { const m = JSON.parse(raw.toString()); if (m.type === "chat") wsMsg.push(m.message); });
  await new Promise<void>(res => ws.on("open", () => res()));

  let okCount = 0;
  for (let i = 0; i < 6; i++) {
    const r = await req(`/api/matches/${MATCH_ID}/chat`, { method: "POST", body: { text: `Great over #${i}!` }, token });
    if (r.status === 201) okCount++;
    else if (i === 5) assert.equal(r.status, 429);
  }
  assert.equal(okCount, 5);
  await new Promise(r => setTimeout(r, 200));
  assert.ok(wsMsg.length >= 5, "chat should broadcast in realtime");
  ws.close();
});

test("Ask the match grounded answers and refusal", async () => {
  const q1 = await req(`/api/matches/${MATCH_ID}/ask`, { method: "POST", body: { question: "Who is the top scorer?" } });
  assert.equal(q1.status, 200);
  assert.match(q1.data.answer, /Top scorer/);
  const q2 = await req(`/api/matches/${MATCH_ID}/ask`, { method: "POST", body: { question: "What is the current score?" } });
  assert.match(q2.data.answer, /Current score is \d+\/\d+/);
  const q3 = await req(`/api/matches/${MATCH_ID}/ask`, { method: "POST", body: { question: "What will the weather be in Chennai next Tuesday?" } });
  assert.match(q3.data.answer.toLowerCase(), /can't|can only answer|don't have/i);
});

test("pure helpers", () => {
  assert.equal(bucketForRuns(5), "0-5");
  assert.equal(bucketForRuns(10), "6-10");
  assert.equal(bucketForRuns(11), "11+");
  assert.equal(pointsForPrediction("0-5", "0-5"), 10);
  assert.equal(pointsForPrediction("0-5", "6-10"), 3);
  assert.equal(pointsForPrediction("0-5", "11+"), 0);
  assert.equal(overLabel(7), "1.1");
  assert.equal(runRate(12, 6), 12);
});
