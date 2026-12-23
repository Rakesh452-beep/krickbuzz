import { prisma } from "./db.js";
import { broadcastBall, broadcastMatchEvent } from "./ws.js";
import { generateCommentary, generateInningsSummary } from "./ai.js";
import { bucketForRuns, bucketToEnum, enumToBucket, pointsForPrediction, overLabel } from "./utils.js";

const MATCH_ID = "demo";
const TEAM_A = "Mumbai Mavericks";
const TEAM_B = "Delhi Dynamos";

const BATSMEN = ["Rohit Blaze", "Vikram Storm", "Arjun Titan", "Sahil Rocket", "Karan Steel", "Dev Guardian", "Ishan Flash", "Ravi Spinner", "Amit Pace", "Neel Swing", "Yash Yorker"];
const BOWLERS = ["Zahir Quick", "Imran Breaker", "Farhan Swing", "Kabir Spin", "Naveen Cutter", "Rahul Thunder"];

type SimState = {
  running: boolean;
  timer: NodeJS.Timeout | null;
};

const state: SimState = { running: false, timer: null };

function pick<T>(arr: T[]): T { return arr[Math.floor(Math.random() * arr.length)]; }

function randomDelivery() {
  // Weighted outcomes
  const roll = Math.random();
  if (roll < 0.04) return { wicket: true, runsOffBat: 0, extras: 0, extraType: null as string | null, isLegal: true, wicketType: pick(["bowled","caught","lbw"]) };
  if (roll < 0.08) return { wicket: false, runsOffBat: 0, extras: 1, extraType: "wide", isLegal: false, wicketType: null };
  if (roll < 0.10) return { wicket: false, runsOffBat: pick([0,1,2,4,6]), extras: 1, extraType: "noball", isLegal: false, wicketType: null };
  if (roll < 0.40) return { wicket: false, runsOffBat: 0, extras: 0, extraType: null, isLegal: true, wicketType: null };
  if (roll < 0.62) return { wicket: false, runsOffBat: 1, extras: 0, extraType: null, isLegal: true, wicketType: null };
  if (roll < 0.75) return { wicket: false, runsOffBat: 2, extras: 0, extraType: null, isLegal: true, wicketType: null };
  if (roll < 0.82) return { wicket: false, runsOffBat: 3, extras: 0, extraType: null, isLegal: true, wicketType: null };
  if (roll < 0.92) return { wicket: false, runsOffBat: 4, extras: 0, extraType: null, isLegal: true, wicketType: null };
  return { wicket: false, runsOffBat: 6, extras: 0, extraType: null, isLegal: true, wicketType: null };
}

export async function ensureDemoMatch() {
  const existing = await prisma.match.findUnique({ where: { id: MATCH_ID } });
  if (existing) return existing;
  return prisma.match.create({
    data: {
      id: MATCH_ID,
      title: `${TEAM_A} vs ${TEAM_B}`,
      teamA: TEAM_A,
      teamB: TEAM_B,
      venue: "Krikbuzz Arena, Mumbai",
      status: "live",
      format: "T20",
      currentInnings: 1,
      battingTeam: TEAM_A,
      bowlingTeam: TEAM_B,
      runs: 0,
      wickets: 0,
      ballsLegal: 0,
      oversLimit: 20,
      striker: BATSMEN[0],
      nonStriker: BATSMEN[1],
      bowler: BOWLERS[0],
    },
  });
}

async function getNextSeq(matchId: string): Promise<number> {
  const last = await prisma.ball.findFirst({ where: { matchId }, orderBy: { seq: "desc" }, select: { seq: true } });
  return (last?.seq ?? 0) + 1;
}

async function scoreOverPredictions(matchId: string, innings: number, over: number) {
  // compute actual runs in that over from balls
  const balls = await prisma.ball.findMany({ where: { matchId, innings, over }, orderBy: { seq: "asc" } });
  if (balls.length === 0) return;
  // Only score when over is complete (6 legal balls) or innings ended mid-over; but we call at over completion.
  const legalCount = balls.filter(b => b.isLegal).length;
  const actualRuns = balls.reduce((sum, b) => sum + b.runsOffBat + b.extras, 0);
  const actualBucket = bucketForRuns(actualRuns);

  const preds = await prisma.prediction.findMany({ where: { matchId, innings, over, points: null } });
  for (const p of preds) {
    const predictedBucket = enumToBucket(p.bucket);
    const pts = pointsForPrediction(predictedBucket, actualBucket);
    await prisma.prediction.update({ where: { id: p.id }, data: { runsActual: actualRuns, points: pts } });
  }
  if (preds.length > 0) {
    broadcastMatchEvent(matchId, { type: "predictions_scored", matchId, innings, over, actualRuns, actualBucket, legalBalls: legalCount });
  }
}

async function resetInnings(match: any) {
  // Swap teams and reset innings; keep match live and looping forever.
  const nextInnings = match.currentInnings >= 2 ? 1 : match.currentInnings + 1;
  const battingTeam = match.battingTeam === match.teamA ? match.teamB : match.teamA;
  const bowlingTeam = match.battingTeam === match.teamA ? match.teamA : match.teamB;
  // AI innings summary (G2) — generated async from stored balls, never blocking play
  (async () => {
    try {
      const summary = await generateInningsSummary(match.id, match.currentInnings, match.battingTeam);
      broadcastMatchEvent(match.id, { type: "innings_summary", matchId: match.id, innings: match.currentInnings, ...summary });
    } catch (e) { console.error("innings summary error", e); }
  })();

  await prisma.match.update({
    where: { id: match.id },
    data: {
      currentInnings: nextInnings,
      battingTeam,
      bowlingTeam,
      runs: 0,
      wickets: 0,
      ballsLegal: 0,
      striker: BATSMEN[0],
      nonStriker: BATSMEN[1],
      bowler: BOWLERS[0],
      status: "live",
    },
  });
  broadcastMatchEvent(match.id, { type: "innings_reset", matchId: match.id, innings: nextInnings, battingTeam, bowlingTeam });
}

export async function simulateOneBall(matchId: string = MATCH_ID) {
  const match = await ensureDemoMatch();
  const fresh = await prisma.match.findUnique({ where: { id: matchId } });
  if (!fresh) return null;

  // If innings complete, score any pending predictions for current over and reset.
  const inningsOver = fresh.wickets >= 10 || fresh.ballsLegal >= fresh.oversLimit * 6;
  if (inningsOver) {
    const currentOver = Math.floor((fresh.ballsLegal >= fresh.oversLimit * 6 ? fresh.ballsLegal - 1 : fresh.ballsLegal) / 6);
    await scoreOverPredictions(matchId, fresh.currentInnings, currentOver);
    await resetInnings(fresh);
    return simulateOneBall(matchId);
  }

  const seq = await getNextSeq(matchId);
  const innings = fresh.currentInnings;
  const over = Math.floor(fresh.ballsLegal / 6); // 0-based current over
  const ballInOver = (fresh.ballsLegal % 6) + 1; // 1-based legal ball slot

  // Determine bowler/striker (rotate bowler per over)
  const bowler = BOWLERS[over % BOWLERS.length];
  const strikerIndex = (fresh.runs + fresh.ballsLegal) % (BATSMEN.length - 1); // simple rotation
  const striker = fresh.striker || BATSMEN[strikerIndex];
  const nonStriker = fresh.nonStriker || BATSMEN[(strikerIndex + 1) % BATSMEN.length];

  // Mark over as "started" conceptually: predictions for this (innings, over) are now locked by time.
  // We broadcast an over_start event on the first ball of the over.
  if (ballInOver === 1) {
    broadcastMatchEvent(matchId, { type: "over_start", matchId, innings, over });
  }

  const outcome = randomDelivery();
  let runsOffBat = outcome.runsOffBat;
  let extras = outcome.extras;
  let extraType = outcome.extraType;
  let wicket = outcome.wicket;
  let wicketType = outcome.wicketType;
  let isLegal = outcome.isLegal;

  // If 10th wicket falls, ensure we don't go below weird state
  let newWickets = fresh.wickets + (wicket ? 1 : 0);
  if (newWickets > 10) { newWickets = 10; wicket = false; wicketType = null; }

  const newRuns = fresh.runs + runsOffBat + extras;
  const newBallsLegal = fresh.ballsLegal + (isLegal ? 1 : 0);
  const overLbl = overLabel(newBallsLegal);

  // striker rotation
  let newStriker = striker;
  let newNonStriker = nonStriker;
  if (wicket) {
    // new batsman comes in
    const nextIndex = Math.min(newWickets + 1, BATSMEN.length - 1);
    newStriker = BATSMEN[nextIndex];
  } else {
    const totalRunsOnBall = runsOffBat + (extraType === "bye" || extraType === "legbye" ? extras : 0);
    if (totalRunsOnBall % 2 === 1) {
      [newStriker, newNonStriker] = [nonStriker, striker];
    }
  }
  // end of over swap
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
    overLabel: overLbl,
    commentary: null as string | null,
  };

  const saved = await prisma.ball.create({ data: ballData });

  await prisma.match.update({
    where: { id: matchId },
    data: {
      runs: newRuns,
      wickets: newWickets,
      ballsLegal: newBallsLegal,
      striker: newStriker,
      nonStriker: newNonStriker,
      bowler,
      currentInnings: innings,
    },
  });

  // Broadcast immediately (never block on commentary)
  broadcastBall(matchId, saved);

  // Score predictions when an over completes (6 legal balls)
  if (isLegal && newBallsLegal % 6 === 0) {
    // over `over` just completed
    scoreOverPredictions(matchId, innings, over).catch((e) => console.error("scoreOverPredictions error", e));
  }

  // Generate commentary async (never blocking live feed)
  (async () => {
    try {
      const commentary = await generateCommentary({
        innings, over, ballInOver: saved.ballInOver, isLegal, runsOffBat, extras, extraType, wicket, wicketType,
        batsman: striker, bowler, runsTotal: newRuns, wicketsTotal: newWickets, overLabel: overLbl,
      });
      await prisma.ball.update({ where: { id: saved.id }, data: { commentary } });
      broadcastMatchEvent(matchId, { type: "commentary", matchId, seq: saved.seq, commentary });
    } catch (e) {
      console.error("commentary error", e);
    }
  })();

  return saved;
}

export function startSimulator(matchId: string = MATCH_ID, intervalMs = 3000) {
  if (state.running) return;
  state.running = true;
  // tick immediately? no, wait interval; but ensure first ball comes soon
  const tick = async () => {
    if (!state.running) return;
    try {
      await simulateOneBall(matchId);
    } catch (e) {
      console.error("simulate tick error", e);
    }
  };
  // first ball after 1s so server boots fast
  setTimeout(tick, 1000);
  state.timer = setInterval(tick, intervalMs);
  console.log(`[sim] started for ${matchId} every ${intervalMs}ms`);
}

export function stopSimulator() {
  state.running = false;
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
}
