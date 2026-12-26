import { Router } from "express";
import { z } from "zod";
import { askTheMatch, transcribeAudio } from "../llm.js";
import { store } from "../db.js";
import { asyncRoute } from "../middleware.js";

export const askRouter = Router({ mergeParams: true });

const askSchema = z.object({
  question: z.string().trim().min(1).max(300),
});

async function currentInningsBalls(matchId: string, innings: number) {
  return store.balls.find({ matchId, innings });
}

askRouter.post("/", asyncRoute(async (req, res) => {
  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Question is required (max 300 chars)" });
  const matchId = String((req.params as Record<string, string>).id);
  const match = await store.matches.findById(matchId);
  if (!match) return res.status(404).json({ error: "Match not found" });
  const balls = await currentInningsBalls(matchId, match.currentInnings);
  const answer = await askTheMatch(parsed.data.question, balls);
  return res.json({ answer });
}));

// Voice "Ask the match": accepts recorded audio, transcribes with Gemini, then
// answers strictly from stored balls. Transcripts can also be sent directly.
const voiceSchema = z.object({
  audioBase64: z.string().min(20).optional(),
  mimeType: z.string().optional(),
  question: z.string().trim().min(1).max(300).optional(),
});

askRouter.post("/voice", asyncRoute(async (req, res) => {
  const parsed = voiceSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Send a voice recording or question" });
  const matchId = String((req.params as Record<string, string>).id);
  const match = await store.matches.findById(matchId);
  if (!match) return res.status(404).json({ error: "Match not found" });

  let question = parsed.data.question || "";
  if (parsed.data.audioBase64) {
    const transcript = await transcribeAudio(parsed.data.audioBase64, parsed.data.mimeType || "audio/webm");
    if (!transcript) {
      return res.status(503).json({ error: "Voice transcription is unavailable. Set GEMINI_API_KEY or use browser voice input." });
    }
    question = transcript;
  }
  if (!question) return res.status(400).json({ error: "Could not hear a question. Please try again." });

  const balls = await currentInningsBalls(matchId, match.currentInnings);
  const answer = await askTheMatch(question, balls);
  return res.json({ question, answer, spoken: true });
}));
