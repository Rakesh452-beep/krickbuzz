import { Router } from "express";
import { store } from "../db.js";
import { requireAuth, requireRole, asyncRoute } from "../middleware.js";
import { MATCH_IDS, simulateOneBall } from "../simulator.js";
import { runRate, overLabel } from "../utils.js";
import { ballToMessage } from "../ws.js";

export const matchesRouter = Router();

function shapeMatch(m: any, detail = false) {
  return {
    id: m._id,
    title: m.title,
    teamA: m.teamA,
    teamB: m.teamB,
    venue: m.venue,
    status: m.status,
    format: m.format,
    currentInnings: m.currentInnings,
    battingTeam: m.battingTeam,
    bowlingTeam: m.bowlingTeam,
    target: m.target ?? null,
    tossWinner: m.tossWinner ?? null,
    tossDecision: m.tossDecision ?? null,
    oversLimit: m.oversLimit ?? 20,
    ...(detail ? { striker: m.striker, nonStriker: m.nonStriker, bowler: m.bowler } : {}),
    score: {
      runs: m.runs,
      wickets: m.wickets,
      overs: overLabel(m.ballsLegal),
      ballsLegal: m.ballsLegal,
      runRate: runRate(m.runs, m.ballsLegal),
    },
  };
}

matchesRouter.get("/", asyncRoute(async (_req, res) => {
  const matches = await Promise.all(MATCH_IDS.map((id) => store.matches.findById(id)));
  return res.json({ matches: matches.filter((match) => match !== null).map((match) => shapeMatch(match)) });
}));

matchesRouter.get("/:id", asyncRoute(async (req, res) => {
  const m = await store.matches.findById(req.params.id);
  if (!m) return res.status(404).json({ error: "Match not found" });
  return res.json({ match: shapeMatch(m, true) });
}));

matchesRouter.get("/:id/balls", asyncRoute(async (req, res) => {
  const matchId = req.params.id;
  const sinceRaw = req.query.since as string | undefined;
  const since = sinceRaw !== undefined ? parseInt(sinceRaw, 10) : -1;
  const match = await store.matches.findById(matchId);
  if (!match) return res.status(404).json({ error: "Match not found" });
  const balls = await store.balls.find(
    !Number.isNaN(since) ? { matchId, seq: { $gt: since } } : { matchId },
  );
  return res.json({
    balls: balls.map(b => ({
      type: "ball",
      seq: b.seq,
      matchId: b.matchId,
      innings: b.innings,
      over: b.over,
      ballInOver: b.ballInOver,
      isLegal: b.isLegal,
      runsOffBat: b.runsOffBat,
      extras: b.extras,
      extraType: b.extraType,
      wicket: b.wicket,
      wicketType: b.wicketType,
      batsman: b.batsman,
      bowler: b.bowler,
      runsTotal: b.runsTotal,
      wicketsTotal: b.wicketsTotal,
      ballsLegal: b.ballsLegal,
      overLabel: b.overLabel,
      commentary: b.commentary,
      timestamp: b.createdAt.toISOString(),
    }))
  });
}));

// Admin only simulate
matchesRouter.post("/:id/simulate", requireAuth, requireRole("admin"), asyncRoute(async (req, res) => {
  const matchId = req.params.id;
  const match = await store.matches.findById(matchId);
  if (!match) return res.status(404).json({ error: "Match not found" });
  const ball = await simulateOneBall(matchId);
  return res.json({ ok: true, ball: ball ? ballToMessage(ball) : null });
}));
