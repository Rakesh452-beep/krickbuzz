import { store, isDuplicateKey } from "./db.js";
import { broadcastBall, broadcastMatchEvent } from "./ws.js";
import { generateInningsSummary } from "./ai.js";
import { commentaryFor, prewarmCommentary } from "./llm.js";
import { sendWicketPush } from "./push.js";
import { bucketForRuns, enumToBucket, isInningsComplete, pointsForPrediction, overLabel } from "./utils.js";

export const MATCH_IDS = ["demo", "demo-2", "demo-3"] as const;

const IPL_TEAMS = [
  { name: "Mumbai Indians", venue: "Wankhede Stadium, Mumbai" },
  { name: "Royal Challengers Bengaluru", venue: "M. Chinnaswamy Stadium, Bengaluru" },
  { name: "Chennai Super Kings", venue: "M. A. Chidambaram Stadium, Chennai" },
  { name: "Sunrisers Hyderabad", venue: "Rajiv Gandhi Stadium, Hyderabad" },
  { name: "Kolkata Knight Riders", venue: "Eden Gardens, Kolkata" },
  { name: "Delhi Capitals", venue: "Arun Jaitley Stadium, Delhi" },
  { name: "Punjab Kings", venue: "PCA Stadium, Mohali" },
  { name: "Rajasthan Royals", venue: "Sawai Mansingh Stadium, Jaipur" },
  { name: "Gujarat Titans", venue: "Narendra Modi Stadium, Ahmedabad" },
  { name: "Lucknow Super Giants", venue: "Ekana Cricket Stadium, Lucknow" },
];

const BATSMEN = [
  "Arjun Mehta", "Rohan Iyer", "Vikram Patel", "Karan Nair",
  "Siddharth Rao", "Manish Verma", "Dev Sharma", "Aarav Singh",
  "Nikhil Das", "Pranav Kulkarni", "Rahul Sen", "Aditya Joshi",
];
const BOWLERS = [
  "Harsh Kumar", "Amit Desai", "Ravi Chauhan", "Sunil Reddy",
  "Deepak Yadav", "Varun Malhotra", "Kunal Pandey", "Mohit Arora",
  "Sandeep Mishra", "Tarun Gill",
];

type SimState = { running: boolean; timer: NodeJS.Timeout | null; activeIndex: number };
const state: SimState = { running: false, timer: null, activeIndex: 0 };

const queues = new Map<string, Promise<any>>();
function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  queues.set(key, next);
  next.then(
    () => { if (queues.get(key) === next) queues.delete(key); },
    () => { if (queues.get(key) === next) queues.delete(key); },
  );
  return next;
}

function pick<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)]; }

function randomDelivery() {
  const roll = Math.random();
  if (roll < 0.04) return { wicket: true, runsOffBat: 0, extras: 0, extraType: null as string | null, isLegal: true, wicketType: pick(["bowled", "caught", "lbw"]) };
  if (roll < 0.08) return { wicket: false, runsOffBat: 0, extras: 1, extraType: "wide", isLegal: false, wicketType: null };
  if (roll < 0.10) return { wicket: false, runsOffBat: pick([0, 1, 2, 4, 6]), extras: 1, extraType: "noball", isLegal: false, wicketType: null };
  if (roll < 0.40) return { wicket: false, runsOffBat: 0, extras: 0, extraType: null, isLegal: true, wicketType: null };
  if (roll < 0.62) return { wicket: false, runsOffBat: 1, extras: 0, extraType: null, isLegal: true, wicketType: null };
  if (roll < 0.75) return { wicket: false, runsOffBat: 2, extras: 0, extraType: null, isLegal: true, wicketType: null };
  if (roll < 0.82) return { wicket: false, runsOffBat: 3, extras: 0, extraType: null, isLegal: true, wicketType: null };
  if (roll < 0.92) return { wicket: false, runsOffBat: 4, extras: 0, extraType: null, isLegal: true, wicketType: null };
  return { wicket: false, runsOffBat: 6, extras: 0, extraType: null, isLegal: true, wicketType: null };
}

function pickTeams() {
  const a = IPL_TEAMS[Math.floor(Math.random() * IPL_TEAMS.length)];
  let b = IPL_TEAMS[Math.floor(Math.random() * IPL_TEAMS.length)];
  while (b.name === a.name) b = IPL_TEAMS[Math.floor(Math.random() * IPL_TEAMS.length)];
  return { a, b };
}

function doToss(teamA: string, teamB: string) {
  const tossWinner = Math.random() < 0.5 ? teamA : teamB;
  const tossDecision: "bat" | "bowl" = Math.random() < 0.6 ? "bat" : "bowl";
  const battingTeam = tossDecision === "bat" ? tossWinner : (tossWinner === teamA ? teamB : teamA);
  const bowlingTeam = battingTeam === teamA ? teamB : teamA;
  return { tossWinner, tossDecision, battingTeam, bowlingTeam };
}

export function activeMatchId(): string {
  return MATCH_IDS[state.activeIndex];
}

// Fresh toss + empty ball log for one match. Called on startup and when a match becomes active.
export async function resetMatchFromToss(matchId: string, status: "live" | "upcoming" = "live") {
  await Promise.all([
    store.balls.deleteByMatch(matchId),
    store.predictions.deleteByMatch(matchId),
    store.chat.deleteByMatch(matchId),
  ]);
  const { a, b } = pickTeams();
  const toss = doToss(a.name, b.name);
  const fields = {
    title: `${a.name} vs ${b.name}`,
    teamA: a.name,
    teamB: b.name,
    venue: a.venue,
    status,
    format: "T20",
    currentInnings: 1,
    battingTeam: toss.battingTeam,
    bowlingTeam: toss.bowlingTeam,
    runs: 0,
    wickets: 0,
    ballsLegal: 0,
    oversLimit: 20,
    target: null,
    tossWinner: toss.tossWinner,
    tossDecision: toss.tossDecision,
    striker: BATSMEN[0],
    nonStriker: BATSMEN[1],
    bowler: BOWLERS[0],
  };
  const existing = await store.matches.findById(matchId);
  const match = existing
    ? await store.matches.updateById(matchId, fields)
    : await store.matches.create({ _id: matchId, ...fields });
  broadcastMatchEvent(matchId, {
    type: "match_reset",
    matchId,
    ...fields,
    innings: 1,
  });
  return match;
}

export async function ensureDemoMatch(matchId: string = MATCH_IDS[0], status: "live" | "upcoming" = "live") {
  const existing = await store.matches.findById(matchId);
  if (existing) return existing;
  return resetMatchFromToss(matchId, status);
}

async function getNextSeq(matchId: string): Promise<number> {
  return (await store.balls.latestSeq(matchId)) + 1;
}

async function scoreOverPredictions(matchId: string, innings: number, over: number) {
  const balls = await store.balls.find({ matchId, innings, over });
  if (balls.length === 0) return;
  const legalCount = balls.filter(b => b.isLegal).length;
  const actualRuns = balls.reduce((sum, b) => sum + b.runsOffBat + b.extras, 0);
  const actualBucket = bucketForRuns(actualRuns);
  const preds = await store.predictions.find({ matchId, innings, over, points: null });
  for (const p of preds) {
    const predictedBucket = enumToBucket(p.bucket as any);
    const pts = pointsForPrediction(predictedBucket, actualBucket);
    await store.predictions.updateResult(p._id, actualRuns, pts);
  }
  if (preds.length > 0) {
    broadcastMatchEvent(matchId, { type: "predictions_scored", matchId, innings, over, actualRuns, actualBucket, legalBalls: legalCount });
  }
}

async function startSecondInnings(match: any) {
  const target = match.runs + 1;
  const battingTeam = match.bowlingTeam;
  const bowlingTeam = match.battingTeam;
  (async () => {
    try {
      const summary = await generateInningsSummary(match._id, match.currentInnings, match.battingTeam);
      broadcastMatchEvent(match._id, { type: "innings_summary", matchId: match._id, innings: match.currentInnings, ...summary });
    } catch (e) { console.error("innings summary error", e); }
  })();

  await store.matches.updateById(match._id, {
    currentInnings: 2,
    battingTeam,
    bowlingTeam,
    runs: 0,
    wickets: 0,
    ballsLegal: 0,
    target,
    striker: BATSMEN[0],
    nonStriker: BATSMEN[1],
    bowler: BOWLERS[0],
    status: "live",
  });
  broadcastMatchEvent(match._id, { type: "innings_break", matchId: match._id, innings: 2, battingTeam, bowlingTeam, target });
}

// Complete current match, then move to the next match in MATCH_IDS (fresh from toss).
async function advanceSeries(match: any) {
  const current = await store.matches.findById(match._id);
  if (!current || current.status === "completed") return;

  (async () => {
    try {
      const summary = await generateInningsSummary(match._id, match.currentInnings, match.battingTeam);
      broadcastMatchEvent(match._id, { type: "innings_summary", matchId: match._id, innings: match.currentInnings, ...summary });
    } catch (e) { console.error("innings summary error", e); }
  })();

  await store.matches.updateById(match._id, { status: "completed" });
  const nextIndex = (state.activeIndex + 1) % MATCH_IDS.length;
  const nextId = MATCH_IDS[nextIndex];
  broadcastMatchEvent(match._id, { type: "match_completed", matchId: match._id, nextMatchId: nextId });

  state.activeIndex = nextIndex;
  const fresh = await resetMatchFromToss(nextId, "live");
  broadcastMatchEvent(nextId, {
    type: "match_started",
    matchId: nextId,
    previousMatchId: match._id,
    title: fresh?.title,
    tossWinner: fresh?.tossWinner,
    tossDecision: fresh?.tossDecision,
    battingTeam: fresh?.battingTeam,
  });
  console.log(`[sim] ${match._id} completed; now live: ${nextId} (fresh toss)`);
  // Warm AI commentary in the background for stored balls of the new match.
  const balls = await store.balls.find({ matchId: nextId });
  if (balls.length) prewarmCommentary(balls).catch(() => {});
}

export async function simulateOneBall(matchId: string = MATCH_IDS[0]) {
  return enqueue(matchId, async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await simulateOneBallUnlocked(matchId);
      } catch (e) {
        if (!isDuplicateKey(e) || attempt === 2) throw e;
      }
    }
    return null;
  });
}

async function simulateOneBallUnlocked(matchId: string = MATCH_IDS[0]) {
  await ensureDemoMatch(matchId, "live");
  let fresh = await store.matches.findById(matchId);
  if (!fresh || fresh.status !== "live") return null;

  const inningsBalls = await store.balls.find({ matchId, innings: fresh.currentInnings });
  const calcRuns = inningsBalls.reduce((s, b) => s + b.runsOffBat + b.extras, 0);
  const calcWickets = inningsBalls.reduce((s, b) => s + (b.wicket ? 1 : 0), 0);
  const calcLegal = inningsBalls.filter(b => b.isLegal).length;
  if (fresh.runs !== calcRuns || fresh.wickets !== calcWickets || fresh.ballsLegal !== calcLegal) {
    const repaired = await store.matches.updateById(matchId, {
      runs: calcRuns,
      wickets: calcWickets,
      ballsLegal: calcLegal,
    });
    if (repaired) fresh = repaired;
  }

  if (isInningsComplete(fresh)) {
    const currentOver = Math.floor((Math.max(1, fresh.ballsLegal) - 1) / 6);
    await scoreOverPredictions(matchId, fresh.currentInnings, Math.max(0, currentOver));

    if (fresh.currentInnings === 1) {
      await startSecondInnings(fresh);
    } else {
      await advanceSeries(fresh);
    }
    return null;
  }

  const seq = await getNextSeq(matchId);
  const innings = fresh.currentInnings;
  const over = Math.floor(fresh.ballsLegal / 6); // 0-based over
  const ballInOver = (fresh.ballsLegal % 6) + 1; // 1-based

  const bowler = BOWLERS[over % BOWLERS.length];
  const strikerIndex = (fresh.ballsLegal + fresh.wickets) % BATSMEN.length;
  const striker = fresh.striker || BATSMEN[strikerIndex];
  const nonStriker = fresh.nonStriker || BATSMEN[(strikerIndex + 1) % BATSMEN.length];

  if (ballInOver === 1) {
    broadcastMatchEvent(matchId, { type: "over_start", matchId, innings, over });
  }

  const outcome = randomDelivery();
  let runsOffBat = outcome.runsOffBat;
  const extras = outcome.extras;
  const extraType = outcome.extraType;
  let wicket = outcome.wicket;
  let wicketType = outcome.wicketType;
  const isLegal = outcome.isLegal;

  let newWickets = fresh.wickets + (wicket ? 1 : 0);
  if (newWickets > 10) { newWickets = 10; wicket = false; wicketType = null; }

  const newRuns = fresh.runs + runsOffBat + extras;
  const newBallsLegal = fresh.ballsLegal + (isLegal ? 1 : 0);
  const overLbl = overLabel(newBallsLegal);

  // striker rotation
  let newStriker = striker;
  let newNonStriker = nonStriker;
  if (wicket) {
    const nextIndex = Math.min(newWickets + 1, BATSMEN.length - 1);
    newStriker = BATSMEN[nextIndex];
  } else {
    const totalRunsOnBall = runsOffBat + (extraType === "bye" || extraType === "legbye" ? extras : 0);
    if (totalRunsOnBall % 2 === 1) {
      [newStriker, newNonStriker] = [nonStriker, striker];
    }
  }
  if (isLegal && newBallsLegal % 6 === 0) {
    [newStriker, newNonStriker] = [newNonStriker, newStriker];
  }

  const ballData = {
    matchId,
    seq,
    innings,
    over,
    ballInOver: isLegal ? ballInOver : Math.max(1, fresh.ballsLegal % 6 === 0 ? 6 : fresh.ballsLegal % 6),
    isLegal,
    runsOffBat,
    extras,
    extraType,
    wicket,
    wicketType,
    batsman: striker,
    bowler,
    striker: newStriker,
    nonStriker: newNonStriker,
    runsTotal: newRuns,
    wicketsTotal: newWickets,
    ballsLegal: newBallsLegal,
    overLabel: overLbl,
    commentary: null as string | null,
  };
  // Instant grounded line from the llm.mjs layer (template or cached AI line).
  ballData.commentary = commentaryFor(ballData).text;

  const saved = await store.balls.create(ballData);

  await store.matches.updateById(matchId, {
    runs: newRuns,
    wickets: newWickets,
    ballsLegal: newBallsLegal,
    striker: newStriker,
    nonStriker: newNonStriker,
    bowler,
    currentInnings: innings,
  });

  broadcastBall(matchId, saved);

  // Push notification for wickets (non-blocking).
  if (saved.wicket) {
    sendWicketPush({
      title: "WICKET!",
      matchId,
      matchTitle: fresh.title,
      batsman: saved.batsman,
      wicketType: saved.wicketType,
      score: `${newRuns}/${newWickets}`,
      overLabel: overLbl,
      seq: saved.seq,
    }).catch((e) => console.warn("[push] wicket alert error", e));
  }

  const updatedMatch = { ...fresh, runs: newRuns, wickets: newWickets, ballsLegal: newBallsLegal };
  if (isInningsComplete(updatedMatch)) {
    const currentOver = Math.floor((Math.max(1, newBallsLegal) - 1) / 6);
    await scoreOverPredictions(matchId, innings, Math.max(0, currentOver));
    if (innings === 1) {
      await startSecondInnings(updatedMatch);
    } else {
      await advanceSeries(updatedMatch);
    }
  } else if (isLegal && newBallsLegal % 6 === 0) {
    scoreOverPredictions(matchId, innings, over).catch((e) => console.error("scoreOverPredictions error", e));
  }

  // Upgrade cached commentary asynchronously when an LLM key is configured.
  (async () => {
    try {
      await prewarmCommentary([saved]);
      const upgraded = commentaryFor(saved);
      if (upgraded.source === "ai") {
        await store.balls.updateCommentary(saved._id, upgraded.text);
        broadcastMatchEvent(matchId, { type: "commentary", matchId, seq: saved.seq, commentary: upgraded.text });
      }
    } catch (e) {
      console.error("commentary error", e);
    }
  })();

  return saved;
}

export async function startSimulator(intervalMs = 3000) {
  if (state.running) return;
  for (const id of MATCH_IDS) await ensureDemoMatch(id, "upcoming");
  const matches = await Promise.all(MATCH_IDS.map((id) => store.matches.findById(id)));
  let activeIndex = matches.findIndex((match) => match?.status === "live");
  if (activeIndex < 0) {
    activeIndex = matches.findIndex((match) => match?.status === "upcoming");
    if (activeIndex < 0) activeIndex = 0;
    if (matches[activeIndex]?.status === "completed") {
      await resetMatchFromToss(MATCH_IDS[activeIndex], "live");
    } else {
      await store.matches.updateById(MATCH_IDS[activeIndex], { status: "live" });
    }
  }
  for (let i = 0; i < MATCH_IDS.length; i++) {
    if (i !== activeIndex && matches[i]?.status === "live") {
      await store.matches.updateById(MATCH_IDS[i], { status: "upcoming" });
    }
  }
  state.activeIndex = activeIndex;
  state.running = true;
  const liveId = MATCH_IDS[activeIndex];
  const activeMatch = await store.matches.findById(liveId);
  broadcastMatchEvent(liveId, {
    type: "match_started",
    matchId: liveId,
    previousMatchId: null,
    title: activeMatch?.title,
    tossWinner: activeMatch?.tossWinner,
    tossDecision: activeMatch?.tossDecision,
    battingTeam: activeMatch?.battingTeam,
  });
  console.log(`[sim] resuming shared series; live ${liveId} every ${intervalMs}ms`);

  const tick = async () => {
    if (!state.running) return;
    const id = activeMatchId();
    try {
      await simulateOneBall(id);
    } catch (e) {
      console.error(`simulate tick error (${id})`, e);
    }
  };
  setTimeout(tick, 1000);
  state.timer = setInterval(tick, intervalMs);
}

export function stopSimulator() {
  state.running = false;
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
}
