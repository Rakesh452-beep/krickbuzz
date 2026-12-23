export type Ball = {
  type: "ball";
  seq: number;
  matchId: string;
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
  striker?: string;
  nonStriker?: string | null;
  runsTotal: number;
  wicketsTotal: number;
  overLabel: string;
  commentary: string | null;
  timestamp: string;
};

export type Match = {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  venue: string;
  status: string;
  format: string;
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  striker?: string;
  nonStriker?: string;
  bowler?: string;
  score: { runs: number; wickets: number; overs: string; ballsLegal: number; runRate: number };
};

export type User = { id: string; email: string; name: string; role: "fan" | "admin" };
export type ChatMessage = { id: string; text: string; userId: string; userName: string; role: string; createdAt: string };
export type LeaderboardEntry = { rank: number; userId: string; name: string; points: number; predictions: number };
