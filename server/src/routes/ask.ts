import { Router } from "express";
import { z } from "zod";
import { answerMatchQuestion } from "../ai.js";
import { prisma } from "../db.js";

export const askRouter = Router({ mergeParams: true });

const askSchema = z.object({
  question: z.string().trim().min(1).max(300),
});

askRouter.post("/", async (req, res) => {
  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Question is required (max 300 chars)" });
  const matchId = String((req.params as Record<string, string>).id);
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) return res.status(404).json({ error: "Match not found" });
  const answer = await answerMatchQuestion(matchId, parsed.data.question);
  return res.json({ answer });
});
