import { Router } from "express";
import { prisma } from "../db.js";
import { requireAuth, requireRole } from "../middleware.js";
import { simulateOneBall } from "../simulator.js";
import { runRate, overLabel } from "../utils.js";
import { ballToMessage } from "../ws.js";

export const matchesRouter = Router();

matchesRouter.get("/", async (_req, res) => {
  const matches = await prisma.match.findMany({ orderBy: { createdAt: "desc" } });
  const shaped = matches.map(m => ({
    id: m.id,
    title: m.title,
    teamA: m.teamA,
    teamB: m.teamB,
    venue: m.venue,
    status: m.status,
    format: m.format,
    currentInnings: m.currentInnings,
    battingTeam: m.battingTeam,
    bowlingTeam: m.bowlingTeam,
    score: {
      runs: m.runs,
      wickets: m.wickets,
      overs: overLabel(m.ballsLegal),
      ballsLegal: m.ballsLegal,
      runRate: runRate(m.runs, m.ballsLegal),
    },
  }));
  return res.json({ matches: shaped });
});

matchesRouter.get("/:id", async (req, res) => {
  const m = await prisma.match.findUnique({ where: { id: req.params.id } });
  if (!m) return res.status(404).json({ error: "Match not found" });
  return res.json({
    match: {
      id: m.id,
      title: m.title,
      teamA: m.teamA,
      teamB: m.teamB,
      venue: m.venue,
      status: m.status,
      format: m.format,
      currentInnings: m.currentInnings,
      battingTeam: m.battingTeam,
      bowlingTeam: m.bowlingTeam,
      striker: m.striker,
      nonStriker: m.nonStriker,
      bowler: m.bowler,
      score: {
        runs: m.runs,
        wickets: m.wickets,
        overs: overLabel(m.ballsLegal),
        ballsLegal: m.ballsLegal,
        runRate: runRate(m.runs, m.ballsLegal),
      },
    }
  });
});

matchesRouter.get("/:id/balls", async (req, res) => {
  const matchId = req.params.id;
  const sinceRaw = req.query.since as string | undefined;
  const since = sinceRaw !== undefined ? parseInt(sinceRaw, 10) : -1;
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) return res.status(404).json({ error: "Match not found" });
  const where: any = { matchId };
  if (!Number.isNaN(since)) where.seq = { gt: since };
  const balls = await prisma.ball.findMany({ where, orderBy: { seq: "asc" } });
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
      overLabel: b.overLabel,
      commentary: b.commentary,
      timestamp: b.createdAt.toISOString(),
    }))
  });
});

// Admin only simulate
matchesRouter.post("/:id/simulate", requireAuth, requireRole("admin"), async (req, res) => {
  const matchId = req.params.id;
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) return res.status(404).json({ error: "Match not found" });
  const ball = await simulateOneBall(matchId);
  return res.json({ ok: true, ball: ball ? ballToMessage(ball) : null });
});
