import { Router } from "express";
import { z } from "zod";
import { store, toPublic, isDuplicateKey } from "../db.js";
import { requireAuth, asyncRoute } from "../middleware.js";
import { bucketToEnum, enumToBucket } from "../utils.js";
import { broadcastMatchEvent } from "../ws.js";

export const predictionsRouter = Router({ mergeParams: true });

const predictionSchema = z.object({
  innings: z.number().int().min(1),
  over: z.number().int().min(0),
  bucket: z.enum(["0-5", "6-10", "11+"]),
});

predictionsRouter.post("/", requireAuth, asyncRoute(async (req, res) => {
  const matchId = String((req.params as Record<string, string>).id);
  const parsed = predictionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid prediction. bucket must be '0-5', '6-10', or '11+'" });
  const { innings, over, bucket } = parsed.data;
  const user = req.user!;

  const match = await store.matches.findById(matchId);
  if (!match) return res.status(404).json({ error: "Match not found" });

  // Lock: predictions are only accepted BEFORE the given over starts.
  const currentOver = Math.floor(match.ballsLegal / 6);
  if (innings < match.currentInnings) return res.status(409).json({ error: "Prediction locked: innings is over" });
  if (innings > match.currentInnings) return res.status(400).json({ error: "Future innings not open yet" });
  if (over < currentOver || (over === currentOver && match.ballsLegal % 6 !== 0)) {
    return res.status(409).json({ error: "Prediction locked: this over has already started" });
  }
  // Requirement: "before each over, fans predict the runs bucket for the next over. Locked when the over starts"
  // So at ball boundary (ballsLegal % 6 === 0), the open over is `currentOver` (0-based next over about to start).
  if (over !== currentOver) {
    return res.status(400).json({ error: `Only the upcoming over (${currentOver}) is open for predictions` });
  }

  try {
    const pred = await store.predictions.create({
      matchId,
      userId: user.userId,
      innings,
      over,
      bucket: bucketToEnum(bucket) as any,
    });
    const shaped = { ...toPublic(pred), bucket: enumToBucket(pred.bucket as any) };
    broadcastMatchEvent(matchId, { type: "prediction", matchId, userId: user.userId, name: user.name, innings, over, bucket });
    return res.status(201).json({ prediction: shaped });
  } catch (e: any) {
    if (isDuplicateKey(e)) return res.status(409).json({ error: "You already predicted for this over" });
    throw e;
  }
}));

export async function getLeaderboard(matchId: string) {
  return store.predictions.leaderboard(matchId);
}

predictionsRouter.get("/leaderboard", asyncRoute(async (req, res) => {
  const matchId = String((req.params as Record<string, string>).id);
  return res.json({ leaderboard: await getLeaderboard(matchId) });
}));
