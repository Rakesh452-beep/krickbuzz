"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, getToken, wsUrl } from "@/lib/api";
import { DEMO_TARGET, IPL_TEAMS } from "@/lib/ipl";
import { getExistingPushSubscription, pushSupportMessage, registerPwa, showWicketNotification, subscribeToPush, subscriptionMatchesKey, unsubscribeFromPush } from "@/lib/pwa";

export type FeedBall = {
  seq: number;
  overLabel: string;
  bowler: string;
  batsman: string;
  runs: number;
  wicket: boolean;
  commentary: string;
  runsTotal?: number;
  wicketsTotal?: number;
};

export type ChatEntry = {
  id: string;
  author: string;
  time: string;
  text: string;
  color: "primary" | "secondary" | "default";
};

export type LeaderRow = { rank: number; name: string; points: number; you?: boolean };

export type AskState = { question: string; verdict: "verified" | "refuse"; answer: string };
export type WicketNotice = { count: number; message: string };

export type BackendBall = {
  type?: string;
  seq: number;
  innings?: number;
  over?: number;
  ballInOver?: number;
  overLabel: string;
  isLegal?: boolean;
  runsOffBat: number;
  extras: number;
  extraType?: string | null;
  wicket: boolean;
  wicketType?: string | null;
  batsman: string;
  bowler: string;
  striker?: string;
  nonStriker?: string | null;
  runsTotal: number;
  wicketsTotal: number;
  ballsLegal?: number;
  commentary?: string | null;
};

export type MatchContextValue = {
  teamA: string;
  teamB: string;
  title: string;
  venue: string;
  matchId: string;
  matches: { id: string; title: string; currentInnings: number; score: string; status: string }[];
  currentInnings: number;
  battingTeam: string;
  bowlingTeam: string;
  target: number | null;
  tossWinner: string;
  tossDecision: string;
  seq: number;
  runs: number;
  wickets: number;
  ballsLegal: number;
  overs: string;
  crr: string;
  needRuns: number;
  remBalls: number;
  strikerShort: string;
  strikerFull: string;
  batter1: string;
  batter1Runs: number;
  batter1Balls: number;
  batter2: string;
  batter2Runs: number;
  batter2Balls: number;
  bowlerShort: string;
  bowlerFull: string;
  bowlerFigures: string;
  recentBalls: (number | "W")[];
  feed: FeedBall[];
  chat: ChatEntry[];
  leaderboard: LeaderRow[];
  status: "synced" | "replaying" | "offline";
  boundary: { runs: number; key: number } | null;
  lockedBucket: string | null;
  openOver: number; // 0-based
  canPredict: boolean;
  ask: AskState;
  replayDemo: () => void;
  previewBoundary: (runs: 4 | 6) => void;
  lockBucket: (bucket: string) => Promise<string | null>;
  sendChat: (text: string) => Promise<{ ok: boolean; error?: string }>;
  askQuestion: (question: string) => Promise<void>;
  askVoice: () => Promise<void>;
  stopVoice: () => void;
  speakAnswer: () => void;
  voiceListening: boolean;
  voiceSpeaking: boolean;
  voiceSupported: boolean;
  wicketAlertsEnabled: boolean;
  wicketNotice: WicketNotice | null;
  dismissWicketNotice: () => void;
  toggleWicketAlerts: () => Promise<string | null>;
  offlineScorecard: boolean;
};

const MatchContext = createContext<MatchContextValue | null>(null);

const DEFAULT_TEAM_A = IPL_TEAMS[0];
const DEFAULT_TEAM_B = IPL_TEAMS[1];

function formatOvers(balls: number) {
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

function shortName(name: string) {
  const parts = name.trim().split(" ");
  return parts.length > 1 ? `${parts[0][0]}. ${parts[parts.length - 1]}` : name;
}

function lastNames(name: string) {
  return name.trim().split(" ").slice(-1)[0];
}

function bowlingFigure(overs: number, maidens: number, runs: number, wickets: number) {
  return `${Math.floor(overs / 6)}.${overs % 6}-${maidens}-${runs}-${wickets}`;
}

function chipForBall(b: { runsOffBat: number; extras: number; wicket: boolean }): number | "W" {
  return b.wicket ? "W" : b.runsOffBat + b.extras;
}

function canPredictFrom(ballsLegal: number): boolean {
  return ballsLegal % 6 === 0 && ballsLegal < 120;
}

type CoreState = {
  seq: number;
  runs: number;
  wickets: number;
  ballsLegal: number;
  bowlerBalls: number;
  bowlerRuns: number;
  bowlerWickets: number;
  recentBalls: (number | "W")[];
  feed: FeedBall[];
  balls: BackendBall[];
};

const INITIAL_CORE: CoreState = {
  seq: 0,
  runs: 0,
  wickets: 0,
  ballsLegal: 0,
  bowlerBalls: 0,
  bowlerRuns: 0,
  bowlerWickets: 0,
  recentBalls: [],
  feed: [],
  balls: [],
};

const INITIAL_MATCH_META = {
  teamA: DEFAULT_TEAM_A.name,
  teamB: DEFAULT_TEAM_B.name,
  title: `${DEFAULT_TEAM_A.name} vs ${DEFAULT_TEAM_B.name}`,
  venue: DEFAULT_TEAM_A.homeVenue,
  currentInnings: 1,
  battingTeam: DEFAULT_TEAM_A.name,
  bowlingTeam: DEFAULT_TEAM_B.name,
  target: null as number | null,
  tossWinner: DEFAULT_TEAM_A.name,
  tossDecision: "bat" as "bat" | "bowl",
};

function statsFromBalls(balls: BackendBall[], striker: string, nonStriker: string, bowler: string) {
  let sRuns = 0, sBalls = 0, nsRuns = 0, nsBalls = 0;
  let bBalls = 0, bRuns = 0, bWickets = 0;
  for (const b of balls) {
    const total = b.runsOffBat + b.extras;
    if (b.batsman === striker) {
      sRuns += b.runsOffBat;
      if (b.isLegal !== false) sBalls += 1;
    } else if (b.batsman === nonStriker) {
      nsRuns += b.runsOffBat;
      if (b.isLegal !== false) nsBalls += 1;
    }
    if (b.bowler === bowler) {
      if (b.isLegal !== false) bBalls += 1;
      bRuns += total;
      if (b.wicket) bWickets += 1;
    }
  }
  return { sRuns, sBalls, nsRuns, nsBalls, bBalls, bRuns, bWickets };
}

export function MatchStateProvider({ children }: { children: React.ReactNode }) {
  const [core, setCore] = useState<CoreState>(INITIAL_CORE);
  const [strikerFull, setStrikerFull] = useState("");
  const [nonStrikerFull, setNonStrikerFull] = useState("");
  const [bowlerFull, setBowlerFull] = useState("");
  const [chat, setChat] = useState<ChatEntry[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderRow[]>([]);
  const [status, setStatus] = useState<"synced" | "replaying" | "offline">("synced");
  const [boundary, setBoundary] = useState<{ runs: number; key: number } | null>(null);
  const [lockedBucket, setLockedBucket] = useState<string | null>(null);
  const [ask, setAsk] = useState<AskState>({ question: "", verdict: "verified", answer: "Loading match data..." });
  const [matchMeta, setMatchMeta] = useState(INITIAL_MATCH_META);
  const [matchId, setMatchId] = useState("demo");
  const [matchReady, setMatchReady] = useState(false);
  const [matches, setMatches] = useState<{ id: string; title: string; currentInnings: number; score: string; status: string }[]>([]);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceSpeaking, setVoiceSpeaking] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [wicketAlertsEnabled, setWicketAlertsEnabled] = useState(false);
  const [wicketNotice, setWicketNotice] = useState<WicketNotice | null>(null);
  const [offlineScorecard, setOfflineScorecard] = useState(false);
  const wicketAlertsRef = useRef(false);
  const notifiedWicketsRef = useRef(new Set<string>());
  const loadedSnapshotMatchRef = useRef<string | null>(null);
  const speakRef = useRef(false);
  const recognitionRef = useRef<any>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const matchIdRef = useRef(matchId);
  matchIdRef.current = matchId;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedId = params.get("match");
    if (requestedId && params.get("history") === "1") {
      setMatchId(requestedId);
      matchIdRef.current = requestedId;
      setMatchReady(true);
      return;
    }

    let cancelled = false;
    fetch("/api/matches")
      .then(async (res) => {
        if (!res.ok) throw new Error(`Could not load matches (${res.status})`);
        return res.json();
      })
      .then((data) => {
        const available = data.matches || [];
        const requested = available.find((item: { id: string }) => item.id === requestedId);
        const liveMatch = available.find((item: { id: string; status: string }) => item.status === "live");
        const selected = requested?.status === "completed" ? liveMatch : requested || liveMatch;
        const id = selected?.id || requestedId || "demo";
        if (cancelled) return;
        setMatchId(id);
        matchIdRef.current = id;
        if (requestedId && id !== requestedId) {
          const u = new URL(window.location.href);
          u.searchParams.delete("match");
          u.searchParams.delete("history");
          window.history.replaceState({}, "", u.pathname + u.search);
        }
      })
      .catch((err) => {
        console.error("[matches] could not select the live match", err);
      })
      .finally(() => {
        if (!cancelled) setMatchReady(true);
      });

    return () => { cancelled = true; };
  }, []);

  const coreRef = useRef(core);
  coreRef.current = core;
  const matchMetaRef = useRef(matchMeta);
  matchMetaRef.current = matchMeta;
  const strikerRef = useRef(strikerFull);
  strikerRef.current = strikerFull;
  const nonStrikerRef = useRef(nonStrikerFull);
  nonStrikerRef.current = nonStrikerFull;
  const bowlerRef = useRef(bowlerFull);
  bowlerRef.current = bowlerFull;
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const replayBadgeRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const boundaryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    registerPwa();
    setVoiceSupported(Boolean(
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition ||
      navigator.mediaDevices?.getUserMedia,
    ));
    const savedAlerts = localStorage.getItem("krikbuzz_wicket_alerts") === "true";
    const supported = !pushSupportMessage() && typeof Notification !== "undefined" && Notification.permission === "granted";
    if (!savedAlerts || !supported) {
      setWicketAlertsEnabled(false);
      wicketAlertsRef.current = false;
      if (savedAlerts) localStorage.setItem("krikbuzz_wicket_alerts", "false");
      return;
    }
    // Restore only if a real Web Push subscription still exists; repair stale VAPID keys when online.
    (async () => {
      const sub = await getExistingPushSubscription();
      if (!sub) {
        setWicketAlertsEnabled(false);
        wicketAlertsRef.current = false;
        localStorage.setItem("krikbuzz_wicket_alerts", "false");
        return;
      }
      try {
        const keyData = await api("/push/key");
        const current = subscriptionMatchesKey(sub, keyData.publicKey)
          ? sub
          : await subscribeToPush(keyData.publicKey);
        await api("/push/subscribe", { method: "POST", body: current.toJSON() });
        setWicketAlertsEnabled(true);
        wicketAlertsRef.current = true;
      } catch (err) {
        console.error("[push] could not restore wicket alert subscription", err);
        setWicketAlertsEnabled(false);
        wicketAlertsRef.current = false;
        localStorage.setItem("krikbuzz_wicket_alerts", "false");
      }
    })();
  }, []);

  // Restore this fan's locked prediction for the currently open over.
  useEffect(() => {
    if (core.ballsLegal % 6 !== 0) return;
    const key = `krikbuzz_pred_${matchId}_${matchMeta.currentInnings}_${Math.floor(core.ballsLegal / 6)}`;
    setLockedBucket(localStorage.getItem(key));
  }, [core.ballsLegal, matchMeta.currentInnings, matchId]);

  const showBoundary = useCallback((runs: number) => {
    if (runs !== 4 && runs !== 6) return;
    if (boundaryTimerRef.current) clearTimeout(boundaryTimerRef.current);
    setBoundary({ runs, key: Date.now() });
    boundaryTimerRef.current = setTimeout(() => setBoundary(null), 1850);
  }, []);

  const flashReplayBadge = useCallback(() => {
    if (replayBadgeRef.current) clearTimeout(replayBadgeRef.current);
    setStatus("replaying");
    replayBadgeRef.current = setTimeout(() => setStatus("synced"), 700);
  }, []);

  const notifyWicket = useCallback((ball: BackendBall, currentMatchId: string, title: string) => {
    const innings = ball.innings ?? matchMetaRef.current.currentInnings;
    const notificationId = `${currentMatchId}:${innings}:${ball.seq}`;
    if (notifiedWicketsRef.current.has(notificationId)) return;
    notifiedWicketsRef.current.add(notificationId);

    const body = `${ball.batsman} ${ball.wicketType || "out"} · ${ball.runsTotal}/${ball.wicketsTotal} (${ball.overLabel} ov) · ${title}`;
    setWicketNotice((current) => ({
      count: (current?.count || 0) + 1,
      message: body,
    }));
    if (wicketAlertsRef.current) {
      void showWicketNotification({
        title: "WICKET!",
        body,
        tag: `wicket-${currentMatchId}-${ball.seq}`,
        url: `/match-centre?match=${encodeURIComponent(currentMatchId)}`,
      });
    }
  }, []);

  const dismissWicketNotice = useCallback(() => setWicketNotice(null), []);

  // Rebuild all derived scoreboard stats strictly from backend ball records.
  const applyBalls = useCallback((balls: BackendBall[], metaOverride?: typeof INITIAL_MATCH_META) => {
    const meta = metaOverride || matchMetaRef.current;
    const seen = new Set<number>();
    const unique: BackendBall[] = [];
    for (const b of balls) {
      if (!seen.has(b.seq)) { seen.add(b.seq); unique.push(b); }
    }
    unique.sort((a, b) => a.seq - b.seq);
    const last = unique[unique.length - 1];
    const striker = last?.striker || meta.battingTeam + " batter";
    const nonStriker = last?.nonStriker || "";
    const bowler = last?.bowler || "";
    const stats = statsFromBalls(unique, striker, nonStriker, bowler);
    setCore({
      seq: last?.seq || 0,
      runs: last?.runsTotal || 0,
      wickets: last?.wicketsTotal || 0,
      ballsLegal: last?.ballsLegal ?? 0,
      bowlerBalls: stats.bBalls,
      bowlerRuns: stats.bRuns,
      bowlerWickets: stats.bWickets,
      recentBalls: unique.slice(-6).map(chipForBall),
      feed: unique.slice(-8).reverse().map(b => ({
        seq: b.seq,
        overLabel: b.overLabel,
        bowler: `${b.bowler} to ${b.batsman}`,
        batsman: b.batsman,
        runs: b.runsOffBat + b.extras,
        wicket: b.wicket,
        commentary: b.commentary || "",
      })),
      balls: unique,
    });
    if (striker) setStrikerFull(striker);
    if (nonStriker) setNonStrikerFull(nonStriker);
    if (bowler) setBowlerFull(bowler);
  }, []);

  const fetchMatchSnapshot = useCallback(async () => {
    const snapshotMatchId = matchIdRef.current;
    const previousSeq = loadedSnapshotMatchRef.current === snapshotMatchId ? coreRef.current.seq : null;
    try {
      const [mRes, bRes, cRes, lbRes, listRes] = await Promise.all([
        fetch(`/api/matches/${snapshotMatchId}`),
        fetch(`/api/matches/${snapshotMatchId}/balls?since=0`),
        fetch(`/api/matches/${snapshotMatchId}/chat`),
        fetch(`/api/matches/${snapshotMatchId}/leaderboard`),
        fetch("/api/matches"),
      ]);
      if (listRes.ok) {
        const listData = await listRes.json();
        setMatches((listData.matches || []).map((x: any) => ({
          id: x.id, title: x.title, currentInnings: x.currentInnings, status: x.status || "live",
          score: `${x.score.runs}/${x.score.wickets} (${x.score.overs})`,
        })));
      }
      if (!mRes.ok || !bRes.ok) return;
      const mData = await mRes.json();
      const bData = await bRes.json();
      const m = mData.match;
      const meta = {
        teamA: m.teamA,
        teamB: m.teamB,
        title: m.title,
        venue: m.venue,
        currentInnings: m.currentInnings,
        battingTeam: m.battingTeam,
        bowlingTeam: m.bowlingTeam,
        target: m.target ?? null,
        tossWinner: m.tossWinner || m.teamA,
        tossDecision: (m.tossDecision || "bat") as "bat" | "bowl",
      };
      setMatchMeta(meta);
      matchMetaRef.current = meta;
      const allBalls: BackendBall[] = bData.balls || [];
      // Scoreboard only reflects the current innings/match, never old innings balls.
      const currentBalls = allBalls.filter((b: BackendBall) => (b.innings ?? m.currentInnings) === m.currentInnings);
      if (previousSeq !== null) {
        for (const ball of currentBalls) {
          if (ball.seq > previousSeq && ball.wicket) notifyWicket(ball, snapshotMatchId, meta.title);
        }
      }
      loadedSnapshotMatchRef.current = snapshotMatchId;
      applyBalls(currentBalls, meta);
      const striker = m.striker || currentBalls[currentBalls.length - 1]?.striker || "Batter";
      setStrikerFull(striker);
      setAsk({
        question: "Who is the top scorer?",
        verdict: "verified",
        answer: `${striker} is batting for ${m.battingTeam}. Ball-by-ball stats are computed from stored deliveries.`,
      });
      const cData = cRes.ok ? await cRes.json().catch(() => ({ messages: [] })) : { messages: [] };
      const lbData = lbRes.ok ? await lbRes.json().catch(() => ({ leaderboard: [] })) : { leaderboard: [] };
      if (cRes.ok) {
        const messages = cData.messages || [];
        setChat(messages.slice(-8).map((msg: any, idx: number) => ({
          id: msg.id || `srv-${idx}`,
          author: msg.userName || "Fan",
          time: msg.createdAt ? new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "",
          text: msg.text,
          color: idx % 2 === 0 ? "primary" : "secondary",
        })));
      }
      if (lbRes.ok) {
        const rows = lbData.leaderboard || [];
        setLeaderboard(rows.slice(0, 4).map((r: any, idx: number) => ({
          rank: idx + 1, name: r.name, points: r.points,
        })));
      }
      setOfflineScorecard(false);
      try {
        localStorage.setItem(`krikbuzz_offline_${matchIdRef.current}`, JSON.stringify({
          meta,
          balls: allBalls,
          chat: cData.messages || [],
          leaderboard: lbData.leaderboard || [],
          savedAt: Date.now(),
        }));
      } catch {}
      return currentBalls[currentBalls.length - 1]?.seq || 0;
    } catch {
      // Offline PWA scorecard: replay the last stored snapshot for this match.
      try {
        const raw = localStorage.getItem(`krikbuzz_offline_${matchIdRef.current}`);
        if (raw) {
          const snap = JSON.parse(raw);
          const meta = snap.meta || INITIAL_MATCH_META;
          setMatchMeta(meta);
          matchMetaRef.current = meta;
          const currentBalls = (snap.balls || []).filter((b: BackendBall) => (b.innings ?? meta.currentInnings) === meta.currentInnings);
          applyBalls(currentBalls, meta);
          if (snap.chat) setChat(snap.chat.slice(-8).map((msg: any, idx: number) => ({
            id: msg.id || `off-${idx}`,
            author: msg.userName || "Fan",
            time: msg.createdAt ? new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "",
            text: msg.text,
            color: idx % 2 === 0 ? "primary" : "secondary",
          })));
          if (snap.leaderboard) setLeaderboard(snap.leaderboard.slice(0, 4).map((r: any, idx: number) => ({
            rank: idx + 1, name: r.name, points: r.points,
          })));
          setOfflineScorecard(true);
        }
      } catch {}
      return 0;
    }
  }, [applyBalls, notifyWicket]);

  const applyBackendBall = useCallback((b: BackendBall) => {
    const meta = matchMetaRef.current;
    if ((b.innings ?? meta.currentInnings) !== meta.currentInnings) return;
    const total = b.runsOffBat + b.extras;
    setCore((prev) => {
      if (b.seq <= prev.seq) return prev;
      const updated = [...prev.balls, b];
      const stats = statsFromBalls(updated, strikerRef.current, nonStrikerRef.current, bowlerRef.current);
      return {
        ...prev,
        seq: b.seq,
        runs: b.runsTotal,
        wickets: b.wicketsTotal,
        ballsLegal: b.ballsLegal ?? prev.ballsLegal + (b.isLegal === false ? 0 : 1),
        bowlerBalls: stats.bBalls,
        bowlerRuns: stats.bRuns,
        bowlerWickets: stats.bWickets,
        recentBalls: updated.slice(-6).map(chipForBall),
        feed: [
          {
            seq: b.seq,
            overLabel: b.overLabel,
            bowler: `${b.bowler} to ${b.batsman}`,
            batsman: b.batsman,
            runs: total,
            wicket: b.wicket,
            commentary: b.commentary || "",
          },
          ...prev.feed,
        ].slice(0, 8),
        balls: updated,
      };
    });
    if (b.striker) { setStrikerFull(b.striker); strikerRef.current = b.striker; }
    if (b.nonStriker) { setNonStrikerFull(b.nonStriker); nonStrikerRef.current = b.nonStriker; }
    if (b.bowler) { setBowlerFull(b.bowler); bowlerRef.current = b.bowler; }
    if (total === 4 || total === 6) showBoundary(total);
    if (b.wicket) notifyWicket(b, matchIdRef.current, meta.title);
  }, [notifyWicket, showBoundary]);

  const refreshLeaderboard = useCallback(() => {
    fetch(`/api/matches/${matchIdRef.current}/leaderboard`)
      .then((r) => r.json())
      .then((d) => {
        const rows = d.leaderboard || [];
        setLeaderboard(rows.slice(0, 4).map((r: any, idx: number) => ({
          rank: idx + 1, name: r.name, points: r.points,
        })));
      })
      .catch(() => {});
  }, []);

  // Initial load + WebSocket live updates.
  useEffect(() => {
    if (!matchReady) return;
    let cancelled = false;

    function connectWs(since: number) {
      if (cancelled || typeof window === "undefined") return;
      try {
        const ws = new WebSocket(wsUrl(matchIdRef.current, since));
        wsRef.current = ws;
        ws.onopen = () => {
          if (!cancelled) setStatus("synced");
        };
        ws.onmessage = (ev) => {
          try {
            const data = JSON.parse(ev.data);
            if (data.type === "ball" && typeof data.seq === "number") {
              applyBackendBall(data as BackendBall);
            } else if (data.type === "commentary" && typeof data.seq === "number") {
              setCore((prev) => ({
                ...prev,
                feed: prev.feed.map((f) => f.seq === data.seq ? { ...f, commentary: data.commentary } : f),
              }));
            } else if (data.type === "chat" && data.message) {
              setChat((prev) => {
                if (prev.some((c) => c.id === data.message.id)) return prev;
                return [...prev, {
                  id: data.message.id,
                  author: data.message.userName || "Fan",
                  time: data.message.createdAt ? new Date(data.message.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "",
                  text: data.message.text,
                  color: "default" as const,
                }].slice(-20);
              });
            } else if (data.type === "snapshot" && data.score) {
              const score = data.score;
              const current = coreRef.current;
              if (
                score.innings !== matchMetaRef.current.currentInnings ||
                score.runs !== current.runs ||
                score.wickets !== current.wickets ||
                score.ballsLegal !== current.ballsLegal
              ) {
                flashReplayBadge();
                fetchMatchSnapshot();
              }
            } else if (data.type === "match_completed" || data.type === "match_started") {
              // Series progresses sequentially: switch the viewer to the newly live match.
              const nextId = data.nextMatchId || (data.matchId !== matchIdRef.current ? data.matchId : null);
              flashReplayBadge();
              if (nextId && nextId !== matchIdRef.current) {
                matchIdRef.current = nextId;
                setMatchId(nextId);
                try {
                  const u = new URL(window.location.href);
                  u.searchParams.delete("match");
                  u.searchParams.delete("history");
                  window.history.replaceState({}, "", u.pathname + u.search);
                } catch {}
                setCore(INITIAL_CORE);
                setChat([]);
                setLeaderboard([]);
                setLockedBucket(null);
                fetchMatchSnapshot().then((seq) => {
                  ws.close();
                  connectWs(seq || 0);
                });
              } else {
                fetchMatchSnapshot().then((seq) => {
                  if (!cancelled && typeof seq === "number" && wsRef.current?.readyState === WebSocket.OPEN) {
                    ws.close();
                    connectWs(seq);
                  }
                });
              }
            } else if (data.type === "innings_break" || data.type === "match_reset") {
              flashReplayBadge();
              fetchMatchSnapshot().then((seq) => {
                if (!cancelled && typeof seq === "number" && wsRef.current?.readyState === WebSocket.OPEN) {
                  ws.close();
                  connectWs(seq);
                }
              });
            } else if (data.type === "predictions_scored" || data.type === "prediction") {
              refreshLeaderboard();
            }
          } catch {}
        };
        ws.onclose = () => {
          if (cancelled) return;
          setStatus("offline");
          reconnectRef.current = setTimeout(() => {
            fetchMatchSnapshot().then((seq) => connectWs(seq || 0));
          }, 1200);
        };
        ws.onerror = () => ws.close();
      } catch { setStatus("offline"); }
    }

    fetchMatchSnapshot().then((seq) => connectWs(seq || 0));
    return () => {
      cancelled = true;
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      if (replayBadgeRef.current) clearTimeout(replayBadgeRef.current);
      if (boundaryTimerRef.current) clearTimeout(boundaryTimerRef.current);
      wsRef.current?.close();
    };
  }, [applyBackendBall, fetchMatchSnapshot, flashReplayBadge, matchReady, refreshLeaderboard]);

  const replayDemo = useCallback(() => {
    flashReplayBadge();
    fetchMatchSnapshot();
  }, [fetchMatchSnapshot, flashReplayBadge]);

  const previewBoundary = useCallback((runs: 4 | 6) => {
    // Boundary preview is display-only; it never mutates the scoreboard.
    showBoundary(runs);
  }, [showBoundary]);

  const lockBucket = useCallback(async (bucket: string): Promise<string | null> => {
    if (!getToken()) return "Sign in to lock your prediction.";
    if (!canPredictFrom(coreRef.current.ballsLegal)) return "Prediction locked: this over has already started.";
    try {
      await api(`/matches/${matchIdRef.current}/predictions`, {
        method: "POST",
        body: {
          innings: matchMetaRef.current.currentInnings,
          over: Math.floor(coreRef.current.ballsLegal / 6),
          bucket,
        },
      });
      setLockedBucket(bucket);
      try {
        const key = `krikbuzz_pred_${matchIdRef.current}_${matchMetaRef.current.currentInnings}_${Math.floor(coreRef.current.ballsLegal / 6)}`;
        localStorage.setItem(key, bucket);
      } catch {}
      return null;
    } catch (err: any) {
      return err.message || "Could not save prediction.";
    }
  }, []);

  const sendChat = useCallback(async (text: string): Promise<{ ok: boolean; error?: string }> => {
    const val = text.trim();
    if (!val) return { ok: false };
    if (!getToken()) return { ok: false, error: "Sign in to join stadium chat." };
    try {
      const d = await api(`/matches/${matchIdRef.current}/chat`, { method: "POST", body: { text: val } });
      // Normally the WebSocket broadcast adds this message; only append locally if WS is down.
      if (wsRef.current?.readyState !== WebSocket.OPEN && d.message) {
        const msg = d.message;
        setChat((prev) => prev.some((c) => c.id === msg.id) ? prev : [...prev, {
          id: msg.id,
          author: msg.userName || "Fan",
          time: "",
          text: msg.text,
          color: "default" as const,
        }].slice(-20));
      }
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err.message || "Could not send message." };
    }
  }, []);

  const speakText = useCallback((text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window) || !text) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1;
      utterance.onstart = () => { speakRef.current = true; setVoiceSpeaking(true); };
      utterance.onend = () => { speakRef.current = false; setVoiceSpeaking(false); };
      utterance.onerror = () => { speakRef.current = false; setVoiceSpeaking(false); };
      window.speechSynthesis.speak(utterance);
    } catch {}
  }, []);

  const askQuestion = useCallback(async (q: string) => {
    const question = q.trim();
    if (!question) return;
    try {
      const data = await api(`/matches/${matchIdRef.current}/ask`, { method: "POST", body: { question } });
      const answer = data.answer || "I can't answer that from this match's data.";
      const verdict = /can't answer|can only answer|don't have/i.test(answer) ? "refuse" : "verified";
      setAsk({ question, verdict, answer });
      if (speakRef.current) speakText(answer);
    } catch (err: any) {
      setAsk({ question, verdict: "refuse", answer: err.message || "Ask the match is unavailable right now." });
    }
  }, [speakText]);

  const stopVoice = useCallback(() => {
    try { recognitionRef.current?.stop(); } catch {}
    try {
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    } catch {}
    try { window.speechSynthesis?.cancel(); } catch {}
    speakRef.current = false;
    setVoiceListening(false);
    setVoiceSpeaking(false);
  }, []);

  // Voice "Ask the match": browser SpeechRecognition primary, Gemini audio fallback.
  const askVoice = useCallback(async () => {
    if (voiceListening) { stopVoice(); return; }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SR) {
      try {
        const rec = new SR();
        rec.lang = "en-IN";
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        recognitionRef.current = rec;
        setAsk({ question: "Listening...", verdict: "verified", answer: "Speak your cricket question now." });
        setVoiceListening(true);
        rec.onresult = (event: any) => {
          const transcript = String(event.results?.[0]?.[0]?.transcript || "").trim();
          setVoiceListening(false);
          if (transcript) {
            speakRef.current = true;
            askQuestion(transcript);
          }
        };
        rec.onerror = () => { setVoiceListening(false); };
        rec.onend = () => { setVoiceListening(false); };
        rec.start();
        return;
      } catch {}
    }
    // MediaRecorder -> Gemini transcription fallback.
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      setVoiceListening(true);
      setAsk({ question: "Listening...", verdict: "verified", answer: "Speak now, then tap the mic again to stop." });
      recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setVoiceListening(false);
        if (!chunks.length) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result || ""));
          reader.readAsDataURL(blob);
        });
        const audioBase64 = dataUrl.split(",")[1] || "";
        try {
          const res = await api(`/matches/${matchIdRef.current}/ask-voice`, {
            method: "POST",
            body: { audioBase64, mimeType: blob.type },
          });
          setAsk({
            question: res.question || "Voice question",
            verdict: /can't answer|can only answer|don't have/i.test(res.answer || "") ? "refuse" : "verified",
            answer: res.answer || "I can't answer that from this match's data.",
          });
          speakText(res.answer);
        } catch (err: any) {
          setAsk({ question: "Voice question", verdict: "refuse", answer: err.message || "Voice transcription is unavailable." });
        }
      };
      recorder.start();
      setTimeout(() => { if (recorder.state === "recording") recorder.stop(); }, 6000);
    } catch {
      setVoiceListening(false);
    }
  }, [askQuestion, speakText, stopVoice, voiceListening]);

  const toggleWicketAlerts = useCallback(async (): Promise<string | null> => {
    const unsupported = pushSupportMessage();
    if (unsupported) {
      setWicketAlertsEnabled(false);
      wicketAlertsRef.current = false;
      localStorage.setItem("krikbuzz_wicket_alerts", "false");
      return unsupported;
    }
    if (wicketAlertsEnabled) {
      try {
        const sub = await getExistingPushSubscription();
        if (sub) await api("/push/unsubscribe", { method: "POST", body: { endpoint: sub.endpoint } }).catch(() => {});
      } catch {}
      await unsubscribeFromPush();
      setWicketAlertsEnabled(false);
      wicketAlertsRef.current = false;
      localStorage.setItem("krikbuzz_wicket_alerts", "false");
      return null;
    }
    if (Notification.permission === "denied") {
      return "Notifications are blocked for this site. Open the site controls beside the address bar, set Notifications to Allow, reload the page, then tap Wickets again. Also check that notifications are enabled for your browser in your device settings.";
    }
    let permission: NotificationPermission = Notification.permission;
    if (permission === "default") {
      try {
        permission = await Notification.requestPermission();
      } catch (err: any) {
        return err?.message || "Your browser could not request notification permission. Check the site and browser notification settings, then try again.";
      }
    }
    if (permission !== "granted") {
      return "Notification permission was not granted. Choose Allow in the browser prompt to enable wicket alerts.";
    }
    try {
      const keyData = await api("/push/key");
      if (!keyData?.publicKey) throw new Error("Push alerts are not configured on the server.");
      const sub = await subscribeToPush(keyData.publicKey);
      await api("/push/subscribe", { method: "POST", body: sub.toJSON() });
      setWicketAlertsEnabled(true);
      wicketAlertsRef.current = true;
      localStorage.setItem("krikbuzz_wicket_alerts", "true");
      return null;
    } catch (err: any) {
      setWicketAlertsEnabled(false);
      wicketAlertsRef.current = false;
      localStorage.setItem("krikbuzz_wicket_alerts", "false");
      return err?.message || "Could not enable wicket alerts. Please try again.";
    }
  }, [wicketAlertsEnabled]);

  const value = useMemo<MatchContextValue>(() => {
    const overs = formatOvers(core.ballsLegal);
    const crr = core.ballsLegal ? ((core.runs / core.ballsLegal) * 6).toFixed(2) : "0.00";
    const isChase = matchMeta.currentInnings === 2 && matchMeta.target != null;
    const needRuns = isChase ? Math.max(0, (matchMeta.target || 0) - core.runs) : 0;
    const remBalls = Math.max(0, 120 - core.ballsLegal);
    const openOver = Math.floor(core.ballsLegal / 6);
    const canPredict = canPredictFrom(core.ballsLegal);
    const stats = statsFromBalls(core.balls, strikerFull, nonStrikerFull, bowlerFull);
    return {
      teamA: matchMeta.teamA,
      teamB: matchMeta.teamB,
      title: matchMeta.title,
      venue: matchMeta.venue,
      matchId,
      matches,
      currentInnings: matchMeta.currentInnings,
      battingTeam: matchMeta.battingTeam,
      bowlingTeam: matchMeta.bowlingTeam,
      target: matchMeta.target,
      tossWinner: matchMeta.tossWinner,
      tossDecision: matchMeta.tossDecision,
      seq: core.seq,
      runs: core.runs,
      wickets: core.wickets,
      ballsLegal: core.ballsLegal,
      overs,
      crr,
      needRuns,
      remBalls,
      strikerShort: shortName(strikerFull || "Batter"),
      strikerFull,
      batter1: shortName(strikerFull || "Batter"),
      batter1Runs: stats.sRuns,
      batter1Balls: stats.sBalls,
      batter2: shortName(nonStrikerFull || "Batter"),
      batter2Runs: stats.nsRuns,
      batter2Balls: stats.nsBalls,
      bowlerShort: shortName(bowlerFull || "Bowler"),
      bowlerFull,
      bowlerFigures: bowlingFigure(stats.bBalls, 0, stats.bRuns, stats.bWickets),
      recentBalls: core.recentBalls,
      feed: core.feed,
      chat,
      leaderboard,
      status,
      boundary,
      lockedBucket,
      openOver,
      canPredict,
      ask,
      replayDemo,
      previewBoundary,
      lockBucket,
      sendChat,
      askQuestion,
      askVoice,
      stopVoice,
      speakAnswer: () => speakText(ask.answer),
      voiceListening,
      voiceSpeaking,
      voiceSupported,
      wicketAlertsEnabled,
      wicketNotice,
      dismissWicketNotice,
      toggleWicketAlerts,
      offlineScorecard,
    };
  }, [core, strikerFull, nonStrikerFull, bowlerFull, chat, leaderboard, status, boundary, lockedBucket, ask, replayDemo, previewBoundary, lockBucket, sendChat, askQuestion, askVoice, stopVoice, speakText, voiceListening, voiceSpeaking, voiceSupported, wicketAlertsEnabled, wicketNotice, dismissWicketNotice, toggleWicketAlerts, offlineScorecard, matchMeta, matchId, matches]);

  return <MatchContext.Provider value={value}>{children}</MatchContext.Provider>;
}

export function useMatch(): MatchContextValue {
  const ctx = useContext(MatchContext);
  if (!ctx) throw new Error("useMatch must be used inside MatchStateProvider");
  return ctx;
}
