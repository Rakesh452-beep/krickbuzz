import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware.js";
import { bucketToEnum, enumToBucket } from "../utils.js";
import { broadcastMatchEvent } from "../ws.js";

export const predictionsRouter = Router({ mergeParams: true });

const predictionSchema = z.object({
  innings: z.number().int().min(1),
  over: z.number().int().min(0),
  bucket: z.enum(["0-5", "6-10", "11+"]),
});

predictionsRouter.post("/", requireAuth, async (req, res) => {
  const matchId = String((req.params as Record<string, string>).id);
  const parsed = predictionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid prediction. bucket must be '0-5', '6-10', or '11+'" });
  const { innings, over, bucket } = parsed.data;
  const user = req.user!;

  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) return res.status(404).json({ error: "Match not found" });

  // Lock: predictions are only accepted BEFORE the given over starts.
  const currentOver = Math.floor(match.ballsLegal / 6);
  if (innings < match.currentInnings) return res.status(409).json({ error: "Prediction locked: innings is over" });
  if (innings > match.currentInnings) return res.status(400).json({ error: "Future innings not open yet" });
  if (over < currentOver || (over === currentOver && match.ballsLegal % 6 !== 0)) {
    return res.status(409).json({ error: "Prediction locked: this over has already started" });
  }
  // Only allow predicting the next over (currentOver) when at the start of an over, or one ahead?
  // Requirement: "before each over, fans predict the runs bucket for the next over. Locked when the over starts"
  // So at ball boundary (ballsLegal % 6 === 0), the open over is `currentOver` (0-based next over about to start).
  if (over !== currentOver) {
    return res.status(400).json({ error: `Only the upcoming over (${currentOver}) is open for predictions` });
  }

  try {
    const pred = await prisma.prediction.create({
      data: { matchId, userId: user.userId, innings, over, bucket: bucketToEnum(bucket) },
    });
    const shaped = { ...pred, bucket: enumToBucket(pred.bucket) };
    broadcastMatchEvent(matchId, { type: "prediction", matchId, userId: user.userId, name: user.name, innings, over, bucket });
    return res.status(201).json({ prediction: shaped });
  } catch (e: any) {
    if (e?.code === "P2002") return res.status(409).json({ error: "You already predicted for this over" });
    throw e;
  }
});

export async function getLeaderboard(matchId: string) {
  const groups = await prisma.prediction.groupBy({
    by: ["userId"],
    where: { matchId },
    _sum: { points: true },
    _count: { _all: true },
    orderBy: { _sum: { points: "desc" } },
    take: 50,
  });
  const userIds = groups.map(g => g.userId);
  const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } });
  const byId = new Map(users.map(u => [u.id, u]));
  return groups.map((g, idx) => ({
    rank: idx + 1,
    userId: g.userId,
    name: byId.get(g.userId)?.name || "Fan",
    points: g._sum.points || 0,
    predictions: g._count._all,
  }));
}

predictionsRouter.get("/leaderboard", async (req, res) => {
  const matchId = String((req.params as Record<string, string>).id);
  return res.json({ leaderboard: await getLeaderboard(matchId) });
});
