import { env } from "./env.js";
import { prisma } from "./db.js";
import { runRate, overLabel } from "./utils.js";

type BallLike = {
  innings: number;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  runsOffBat: number;
  extras: number;
  extraType: string | null;
  wicket: boolean;
  wicketType: string | null;
  batsman: string;
  bowler: string;
  runsTotal: number;
  wicketsTotal: number;
  overLabel: string;
};

async function callLLM(system: string, user: string): Promise<string | null> {
  // Try Groq (OpenAI-compatible) first, then OpenRouter, then Gemini.
  try {
    if (env.GROQ_API_KEY) {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.GROQ_API_KEY}` },
        body: JSON.stringify({
          model: env.AI_MODEL || "llama-3.1-8b-instant",
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
          temperature: 0.4,
          max_tokens: 120,
        }),
      });
      if (!res.ok) return null;
      const data: any = await res.json();
      return data?.choices?.[0]?.message?.content?.trim() || null;
    }
    if (env.OPENROUTER_API_KEY) {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.OPENROUTER_API_KEY}` },
        body: JSON.stringify({
          model: env.AI_MODEL || "meta-llama/llama-3.1-8b-instruct",
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
          temperature: 0.4,
          max_tokens: 120,
        }),
      });
      if (!res.ok) return null;
      const data: any = await res.json();
      return data?.choices?.[0]?.message?.content?.trim() || null;
    }
    if (env.GEMINI_API_KEY) {
      const model = process.env.GEMINI_MODEL || "gemini-1.5-flash";
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${system}\n\n${user}` }] }],
          generationConfig: { temperature: 0.4, maxOutputTokens: 120 },
        }),
      });
      if (!res.ok) return null;
      const data: any = await res.json();
      return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
    }
  } catch {
    return null;
  }
  return null;
}

export function deterministicCommentary(ball: BallLike): string {
  const base = `Over ${ball.overLabel}, ${ball.batsman} vs ${ball.bowler}:`;
  if (ball.wicket) {
    return `${base} OUT! ${ball.batsman} is gone${ball.wicketType ? ` (${ball.wicketType})` : ""}. Score ${ball.runsTotal}/${ball.wicketsTotal}.`;
  }
  if (ball.extraType === "wide") return `${base} wide ball, 1 extra. Score ${ball.runsTotal}/${ball.wicketsTotal}.`;
  if (ball.extraType === "noball") return `${base} no-ball! ${ball.runsOffBat + ball.extras} run(s) added. Score ${ball.runsTotal}/${ball.wicketsTotal}.`;
  if (ball.runsOffBat === 6) return `${base} SIX! Launched over the boundary. Score ${ball.runsTotal}/${ball.wicketsTotal}.`;
  if (ball.runsOffBat === 4) return `${base} FOUR! Timed beautifully to the rope. Score ${ball.runsTotal}/${ball.wicketsTotal}.`;
  if (ball.runsOffBat === 0) return `${base} no run, solid defense. Score ${ball.runsTotal}/${ball.wicketsTotal}.`;
  return `${base} ${ball.runsOffBat} run(s) taken. Score ${ball.runsTotal}/${ball.wicketsTotal}.`;
}

export async function generateCommentary(ball: BallLike): Promise<string> {
  const facts = JSON.stringify(ball);
  const system = "You are a cricket commentator. Write exactly ONE short line of commentary (max 20 words). Use ONLY the facts provided. Do not invent player names, scores, or events not in the facts. Do not mention facts not present.";
  const user = `Ball facts: ${facts}`;
  const llm = await callLLM(system, user);
  if (llm) {
    // Guardrail: basic sanity - if it mentions a number not present, fall back.
    const numbersInFact = new Set((facts.match(/\d+/g) || []).map(String));
    const numbersInOut = (llm.match(/\d+/g) || []).map(String);
    const invented = numbersInOut.some((n) => !numbersInFact.has(n));
    if (!invented && llm.length < 200) return llm.replace(/\s+/g, " ").trim();
  }
  return deterministicCommentary(ball);
}

// --- Moderation ---
const BAD_WORDS = [
  "fuck","shit","bitch","asshole","bastard","cunt","dick","pussy","slut","whore",
  "motherfucker","fucker","nigger","nigga","fag","faggot","retard","chutiya","madarchod","bhenchod","bc","mc","gandu","harami"
];

export async function moderateChat(text: string): Promise<{ allowed: boolean; reason?: string }> {
  const lower = text.toLowerCase();
  for (const w of BAD_WORDS) {
    // match word start so inflections like "fucking" / "shitty" are also blocked
    const re = new RegExp(`(^|\\W)${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i");
    if (re.test(lower)) return { allowed: false, reason: "Message blocked by moderation." };
  }
  // Optional LLM moderation for subtle abuse; fail-open only if clearly safe, but prefer safe fallback.
  if (env.GROQ_API_KEY || env.OPENROUTER_API_KEY || env.GEMINI_API_KEY) {
    const system = "You are a content moderator for a family-friendly cricket chat. Reply with only ALLOW or BLOCK. Block hate speech, harassment, sexual content, threats, slurs, or abusive insults. Allow normal cricket talk and mild frustration like 'that was bad'.";
    const user = `Message: ${text}`;
    const llm = await callLLM(system, user);
    if (llm) {
      if (/\bBLOCK\b/i.test(llm)) return { allowed: false, reason: "Message blocked by moderation." };
      if (/\bALLOW\b/i.test(llm)) return { allowed: true };
    }
  }
  return { allowed: true };
}

// --- Innings summary (3 grounded highlights) ---
export async function generateInningsSummary(matchId: string, innings: number, battingTeam: string): Promise<{ title: string; highlights: string[] }> {
  const balls = await prisma.ball.findMany({ where: { matchId, innings }, orderBy: { seq: "asc" } });
  const totalRuns = balls.reduce((s, b) => s + b.runsOffBat + b.extras, 0);
  const wickets = balls.filter(b => b.wicket).length;
  const sixes = balls.filter(b => b.runsOffBat === 6).length;
  const fours = balls.filter(b => b.runsOffBat === 4).length;
  const byBatsman = new Map<string, number>();
  for (const b of balls) byBatsman.set(b.batsman, (byBatsman.get(b.batsman) || 0) + b.runsOffBat);
  const top = [...byBatsman.entries()].sort((a, b) => b[1] - a[1])[0];
  const byOver = new Map<number, number>();
  for (const b of balls) byOver.set(b.over, (byOver.get(b.over) || 0) + b.runsOffBat + b.extras);
  const bestOver = [...byOver.entries()].sort((a, b) => b[1] - a[1])[0];

  const facts = {
    team: battingTeam, innings, totalRuns, wickets, sixes, fours,
    topScorer: top ? { name: top[0], runs: top[1] } : null,
    bestOver: bestOver ? { over: bestOver[0] + 1, runs: bestOver[1] } : null,
  };
  const highlights = [
    top ? `${top[0]} top-scored with ${top[1]} run(s).` : "No batting runs recorded.",
    `${sixes} six(es) and ${fours} four(s) were hit.`,
    bestOver ? `Over ${bestOver[0] + 1} was the biggest, yielding ${bestOver[1]} run(s).` : "No overs recorded.",
    `${wickets} wicket(s) fell in the innings.`,
  ].slice(0, 3);

  const system = "You write a 1-line title and exactly 3 short bullet highlights for a cricket innings recap. Use ONLY the provided facts. Do not invent any number, player, or event. Return JSON: {\"title\": string, \"highlights\": string[3]}";
  const llm = await callLLM(system, JSON.stringify(facts));
  if (llm) {
    try {
      const parsed = JSON.parse(llm.replace(/^```json\s*|```$/g, "").trim());
      const out = [parsed.title, ...(Array.isArray(parsed.highlights) ? parsed.highlights : [])].join(" ");
      const factNums = new Set((JSON.stringify(facts).match(/\d+/g) || []).map(String));
      const outNums = (out.match(/\d+/g) || []).map(String);
      if (Array.isArray(parsed.highlights) && parsed.highlights.length === 3 && typeof parsed.title === "string" && !outNums.some(n => !factNums.has(n))) {
        return { title: parsed.title.slice(0, 90), highlights: parsed.highlights.map((h: string) => String(h).slice(0, 160)) };
      }
    } catch {}
  }
  return { title: `${battingTeam} innings recap — ${totalRuns}/${wickets}`, highlights };
}

// --- Ask the match (grounded) ---
export async function answerMatchQuestion(matchId: string, question: string): Promise<string> {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) return "I can't answer that because the match was not found.";

  const balls = await prisma.ball.findMany({ where: { matchId }, orderBy: { seq: "asc" } });
  if (balls.length === 0) {
    return "No ball data is available for this match yet, so I can't answer from match data.";
  }

  const q = question.toLowerCase();

  // Compute grounded stats
  const totalRuns = match.runs;
  const wickets = match.wickets;
  const legalBalls = match.ballsLegal;
  const rr = runRate(totalRuns, legalBalls);
  const ov = overLabel(legalBalls);

  // top scorer
  const runsByBatsman = new Map<string, number>();
  const ballsByBatsman = new Map<string, number>();
  for (const b of balls) {
    runsByBatsman.set(b.batsman, (runsByBatsman.get(b.batsman) || 0) + b.runsOffBat);
    if (b.isLegal || b.extraType === "noball") { // faced (rough)
      ballsByBatsman.set(b.batsman, (ballsByBatsman.get(b.batsman) || 0) + 1);
    }
  }
  let topScorer = ""; let topRuns = -1;
  for (const [name, r] of runsByBatsman) { if (r > topRuns) { topRuns = r; topScorer = name; } }

  // top wicket taker
  const wicketsByBowler = new Map<string, number>();
  for (const b of balls) { if (b.wicket) wicketsByBowler.set(b.bowler, (wicketsByBowler.get(b.bowler) || 0) + 1); }
  let topBowler = ""; let topWk = -1;
  for (const [name, w] of wicketsByBowler) { if (w > topWk) { topWk = w; topBowler = name; } }

  const lastBall = balls[balls.length - 1];
  const sixes = balls.filter(b => b.runsOffBat === 6).length;
  const fours = balls.filter(b => b.runsOffBat === 4).length;

  // Intent routing (deterministic)
  if (/(top scorer|highest scorer|most runs|leading run)/.test(q)) {
    return `Top scorer so far is ${topScorer} with ${topRuns} run(s) (from stored ball data).`;
  }
  if (/(top wicket|most wicket|leading wicket|highest wicket)/.test(q)) {
    if (topWk <= 0) return "No wickets have fallen yet based on stored ball data.";
    return `Top wicket-taker so far is ${topBowler} with ${topWk} wicket(s) (from stored ball data).`;
  }
  if (/(score|total|how many runs|runs so far)/.test(q) && !/(run rate|strike rate)/.test(q)) {
    return `Current score is ${totalRuns}/${wickets} in ${ov} overs (innings ${match.currentInnings}).`;
  }
  if (/(wicket|how many wicket)/.test(q)) {
    return `${wickets} wicket(s) have fallen. Current score: ${totalRuns}/${wickets} in ${ov} overs.`;
  }
  if (/(run rate|rr\b|current rr)/.test(q)) {
    return `Current run rate is ${rr} runs per over (${totalRuns} runs in ${ov} overs).`;
  }
  if (/(over|overs)/.test(q)) {
    return `The match is at ${ov} overs (innings ${match.currentInnings}, ${match.format}, ${match.oversLimit} overs limit).`;
  }
  if (/(last ball|previous ball|what happened)/.test(q)) {
    const w = lastBall.wicket ? `WICKET (${lastBall.wicketType || "out"})` : `${lastBall.runsOffBat} run(s) off bat`;
    const ex = lastBall.extras ? `, ${lastBall.extras} extra(s)${lastBall.extraType ? ` (${lastBall.extraType})` : ""}` : "";
    return `Last ball (over ${lastBall.overLabel}, ${lastBall.batsman} vs ${lastBall.bowler}): ${w}${ex}. Score: ${lastBall.runsTotal}/${lastBall.wicketsTotal}.`;
  }
  if (/(six|6s|sixes)/.test(q)) {
    return `There have been ${sixes} six(es) so far (from stored ball data).`;
  }
  if (/(four|4s|fours)/.test(q)) {
    return `There have been ${fours} four(s) so far (from stored ball data).`;
  }
  if (/(who.*bat|striker|batting)/.test(q)) {
    return `Current batter(s): striker ${match.striker || "N/A"}, non-striker ${match.nonStriker || "N/A"}. Batting team: ${match.battingTeam}.`;
  }
  if (/(bowler|who.*bowl)/.test(q)) {
    return `Current bowler is ${match.bowler || "N/A"} (${match.bowlingTeam}).`;
  }
  if (/(summary|status|what's happening|whats happening)/.test(q)) {
    return `${match.teamA} vs ${match.teamB}: ${match.battingTeam} ${totalRuns}/${wickets} in ${ov} overs (RR ${rr}). Top scorer: ${topScorer} (${topRuns}).`;
  }

  // Fallback: try to answer using LLM but ONLY with grounded facts, and refuse if not in facts.
  const facts = {
    match: { id: match.id, title: match.title, teamA: match.teamA, teamB: match.teamB, venue: match.venue, status: match.status, innings: match.currentInnings, battingTeam: match.battingTeam, bowlingTeam: match.bowlingTeam },
    score: { runs: totalRuns, wickets, overs: ov, legalBalls, runRate: rr },
    topScorer: { name: topScorer, runs: topRuns },
    topWicketTaker: { name: topBowler, wickets: topWk },
    sixes, fours,
    lastBall: lastBall ? { overLabel: lastBall.overLabel, batsman: lastBall.batsman, bowler: lastBall.bowler, runsOffBat: lastBall.runsOffBat, extras: lastBall.extras, extraType: lastBall.extraType, wicket: lastBall.wicket, wicketType: lastBall.wicketType, runsTotal: lastBall.runsTotal, wicketsTotal: lastBall.wicketsTotal } : null,
  };
  const system = "You answer questions about a live cricket match. Use ONLY the provided facts. Do not invent any number, player, or event not in the facts. If the facts do not contain the answer, reply exactly: 'I can only answer from match data I have, and I don't have that information.' Keep answer to 1-2 short sentences.";
  const user = `Facts: ${JSON.stringify(facts)}\nQuestion: ${question}`;
  const llm = await callLLM(system, user);
  if (llm) {
    // Guardrail: reject if contains numbers not in facts
    const factNums = new Set((JSON.stringify(facts).match(/\d+(\.\d+)?/g) || []).map(String));
    const outNums = (llm.match(/\d+(\.\d+)?/g) || []).map(String);
    const invented = outNums.some((n) => !factNums.has(n));
    if (!invented) return llm.trim();
  }
  return "I can only answer from match data I have, and I don't have that information. Try asking about score, top scorer, wickets, run rate, overs, or the last ball.";
}
