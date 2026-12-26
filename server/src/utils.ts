export function bucketForRuns(runs: number): "0-5" | "6-10" | "11+" {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

export function bucketToEnum(bucket: string): "R0_5" | "R6_10" | "R11P" {
  if (bucket === "0-5") return "R0_5";
  if (bucket === "6-10") return "R6_10";
  return "R11P";
}

export function enumToBucket(v: string): "0-5" | "6-10" | "11+" {
  if (v === "R0_5") return "0-5";
  if (v === "R6_10") return "6-10";
  return "11+";
}

export function pointsForPrediction(predicted: string, actual: string): number {
  if (predicted === actual) return 10;
  const order = ["0-5", "6-10", "11+"];
  const pi = order.indexOf(predicted);
  const ai = order.indexOf(actual);
  if (Math.abs(pi - ai) === 1) return 3;
  return 0;
}

export function overLabel(legalBalls: number): string {
  const overs = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return `${overs}.${balls}`;
}

export function runRate(runs: number, legalBalls: number): number {
  if (legalBalls === 0) return 0;
  return +(runs / (legalBalls / 6)).toFixed(2);
}

export function isInningsComplete(match: {
  currentInnings: number;
  target: number | null;
  runs: number;
  wickets: number;
  ballsLegal: number;
  oversLimit: number;
}): boolean {
  return match.ballsLegal >= match.oversLimit * 6 ||
    match.wickets >= 10 ||
    (match.currentInnings === 2 && match.target !== null && match.runs >= match.target);
}
