import { test } from "node:test";
import assert from "node:assert/strict";
import { answerFrom, detectIntent } from "../src/llm.js";

const balls = [
  { over: 0, ballInOver: 1, isLegal: true, runsOffBat: 4, extras: 0, wicket: false, batsman: "Ava", bowler: "Sam" },
  { over: 0, ballInOver: 2, isLegal: true, runsOffBat: 0, extras: 0, wicket: true, wicketType: "bowled", batsman: "Bea", bowler: "Sam" },
  { over: 0, ballInOver: 3, isLegal: true, runsOffBat: 6, extras: 0, wicket: false, batsman: "Cy", bowler: "Jo" },
  { over: 0, ballInOver: 4, isLegal: false, runsOffBat: 0, extras: 1, extraType: "wide", wicket: false, batsman: "Cy", bowler: "Jo" },
];

test("quick Ask AI questions map to supported grounded intents", () => {
  const questions = [
    ["Who is the top scorer?", "top_scorer"],
    ["What is the current score?", "score"],
    ["Who has taken the most wickets?", "top_wicket_taker"],
    ["What is the current run rate?", "run_rate"],
    ["How many wickets have fallen?", "wicket_count"],
    ["How many fours have been hit?", "fours"],
    ["How many sixes have been hit?", "sixes"],
    ["What happened on the last ball?", "last_ball"],
    ["Which bowler is bowling now?", "current_bowler"],
    ["How many overs have been bowled?", "overs"],
    ["Give me an innings summary.", "summary"],
  ] as const;

  for (const [question, intent] of questions) {
    assert.equal(detectIntent(question).intent, intent, question);
  }
});

test("Ask AI computes additional answers from stored balls", () => {
  assert.equal(answerFrom({ intent: "score" }, balls), "Current score is 11/1 in 0.3 overs.");
  assert.equal(answerFrom({ intent: "run_rate" }, balls), "Current run rate is 22 runs per over.");
  assert.equal(answerFrom({ intent: "fours" }, balls), "1 four(s) have been hit.");
  assert.match(answerFrom({ intent: "last_ball" }, balls), /Last ball 1\.4: 1 run\(s\)/);
  assert.match(answerFrom({ intent: "summary" }, balls), /Innings summary: 11\/1 in 0\.3 overs/);
});
