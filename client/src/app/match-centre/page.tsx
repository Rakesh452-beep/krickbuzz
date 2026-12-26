"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useMatch } from "@/components/MatchStateProvider";

type Tab = "live" | "predict" | "chat" | "ask";

const BUCKETS = ["0-5", "6-10", "11+"] as const;
const ASK_QUESTIONS = [
  "Who is the top scorer?",
  "What is the current score?",
  "Who has taken the most wickets?",
  "What is the current run rate?",
  "How many wickets have fallen?",
  "How many fours have been hit?",
  "How many sixes have been hit?",
  "What happened on the last ball?",
  "Which bowler is bowling now?",
  "How many overs have been bowled?",
  "Give me an innings summary.",
];

function ballChipClass(value: number | "W") {
  if (value === "W") return "bg-light-wicket text-light-on-wicket";
  if (value >= 4) return "bg-light-boundary text-light-on-boundary";
  if (value === 0) return "bg-light-surface-container-low text-light-on-surface-variant";
  return "bg-light-surface-container-low text-light-on-surface";
}

export default function MatchCentrePage() {
  const m = useMatch();
  const [tab, setTab] = useState<Tab>("live");
  const [chatText, setChatText] = useState("");
  const [chatError, setChatError] = useState("");
  const [wicketError, setWicketError] = useState<string | null>(null);
  const [predictError, setPredictError] = useState("");
  const [askInput, setAskInput] = useState("");
  const tabsRef = useRef<(HTMLButtonElement | null)[]>([]);

  const tabs: { key: Tab; label: string }[] = [
    { key: "live", label: "Live" },
    { key: "predict", label: "Predict" },
    { key: "chat", label: "Chat" },
    { key: "ask", label: "Ask AI" },
  ];

  function activateTab(name: Tab) {
    setTab(name);
  }

  function onTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
    if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
    if (e.key === "Home") nextIdx = 0;
    if (e.key === "End") nextIdx = tabs.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      tabsRef.current[nextIdx]?.focus();
      activateTab(tabs[nextIdx].key);
    }
  }

  async function submitChat(e: React.FormEvent) {
    e.preventDefault();
    const res = await m.sendChat(chatText);
    if (!res.ok) {
      setChatError(res.error || "Could not send message.");
      return;
    }
    setChatError("");
    setChatText("");
  }

  const badgeClasses =
    m.status === "replaying"
      ? "bg-light-warning-container text-light-on-warning-container"
      : "bg-light-secondary-container text-light-on-secondary-container";
  const badgeDot =
    m.status === "replaying" ? "bg-light-warning" : "bg-light-secondary";
  const badgeText =
    m.status === "replaying"
      ? `Replaying #${m.seq}...`
      : m.status === "offline"
        ? `Reconnecting · #${m.seq}`
        : `Synced · #${m.seq}`;
  const selectedMatchStatus = m.matches.find((match) => match.id === m.matchId)?.status || "live";

  return (
    <div className="min-h-[884px] max-w-md mx-auto bg-light-surface flex flex-col relative">
      {/* Top Brand & Match Bar */}
      <header className="bg-light-surface-container-lowest border-b border-light-outline-variant px-page-margin py-gutter-md flex items-center justify-between gap-gutter-sm">
        <Link href="/" className="flex items-center gap-gutter-sm shrink-0">
          <span className="w-3 h-3 rounded-full bg-light-primary shrink-0" aria-hidden="true" />
          <span className="font-headline text-headline-md text-light-on-surface whitespace-nowrap" data-design-text-token="headline-md">Krikbuzz Live</span>
        </Link>
        <div className="flex items-center gap-gutter-xs">
          <span data-component-id="badge-status" data-component-type="badge" data-component-variant="status" role="status" id="ws-status-badge" className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full ${badgeClasses}`}>
            <span className={`w-2 h-2 rounded-full ${badgeDot}`} aria-hidden="true" />
            <span id="ws-status-text" className="font-mono text-mono-sm tabular-nums" data-design-text-token="mono-sm">{badgeText}</span>
          </span>
          <button type="button" id="wicket-alerts-btn" aria-pressed={m.wicketAlertsEnabled} aria-label={m.wicketNotice ? `Wickets, ${m.wicketNotice.count} new wicket notification(s)` : "Wickets"} onClick={async () => {
            const error = await m.toggleWicketAlerts();
            setWicketError(error);
          }} className="relative inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-light-surface-container-low border border-light-outline-variant text-light-on-surface font-label text-label-sm hover:bg-light-surface-container transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary" title={m.wicketAlertsEnabled ? "Wicket alerts on — tap to turn off" : "Turn on wicket push notifications"}>
            <span className="material-symbols-outlined text-body-md" aria-hidden="true">{m.wicketAlertsEnabled ? "notifications_active" : "notifications_off"}</span>
            <span data-design-text-token="label-sm">Wickets</span>
            {m.wicketNotice && (
              <span aria-hidden="true" className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-light-wicket px-1 font-mono text-[10px] leading-none text-light-on-wicket">
                {m.wicketNotice.count > 9 ? "9+" : m.wicketNotice.count}
              </span>
            )}
          </button>
        </div>
      </header>

      {wicketError && (
        <div id="wicket-alert-error" role="alert" className="bg-light-error-container text-light-on-error-container px-page-margin py-gutter-sm flex items-start justify-between gap-gutter-sm font-body text-body-sm">
          <span>{wicketError}</span>
          <button type="button" onClick={() => setWicketError(null)} aria-label="Dismiss wicket alert message" className="shrink-0 rounded-sm hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary">
            <span className="material-symbols-outlined text-body-md" aria-hidden="true">close</span>
          </button>
        </div>
      )}

      {m.wicketNotice && (
        <div id="wicket-notification" role="alert" className="bg-light-wicket text-light-on-wicket px-page-margin py-gutter-sm flex items-center justify-between gap-gutter-sm font-body text-body-sm">
          <div className="min-w-0">
            <p className="font-label text-label-sm">WICKET{m.wicketNotice.count > 1 ? ` · ${m.wicketNotice.count} new` : ""}</p>
            <p>{m.wicketNotice.message}</p>
          </div>
          <button type="button" onClick={m.dismissWicketNotice} aria-label="Dismiss wicket notification" className="shrink-0 rounded-sm hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary">
            <span className="material-symbols-outlined text-body-md" aria-hidden="true">close</span>
          </button>
        </div>
      )}

      {/* Live Match Switcher */}
      <nav aria-label="Live matches" className="bg-light-surface-container-low border-b border-light-outline-variant px-page-margin py-gutter-xs flex items-center gap-gutter-xs overflow-x-auto">
        {m.matches.length > 1 ? m.matches.map((item) => (
          <Link key={item.id} href={`/match-centre?match=${encodeURIComponent(item.id)}${item.status === "completed" ? "&history=1" : ""}`} className={`shrink-0 px-gutter-sm py-gutter-xs rounded-full font-label text-label-sm transition-colors ${item.id === m.matchId ? "bg-light-primary text-light-on-primary" : "bg-light-surface-container-lowest text-light-on-surface-variant border border-light-outline-variant"}`}>
            {item.title} · {item.score}{item.status === "completed" ? " · Done" : item.status === "upcoming" ? " · Upcoming" : ""}
          </Link>
        )) : null}
      </nav>

      {/* Sticky Live Scoreboard */}
      <section aria-label="Live scoreboard" className="sticky top-0 z-20 bg-light-surface-container-lowest border-b border-light-outline-variant px-page-margin py-gutter-md flex flex-col gap-gutter-sm">
        <div className="flex items-center justify-between gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm">
            <span className="px-gutter-sm py-gutter-xs rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm" data-design-text-token="label-sm">
              {selectedMatchStatus === "completed" ? "DONE" : selectedMatchStatus === "upcoming" ? "UPCOMING" : "LIVE"}
            </span>
            <span className="font-title text-title-sm text-light-on-surface" data-design-text-token="title-sm">{m.title} · Tata IPL T20</span>
          </div>
          <span className="font-mono text-mono-sm tabular-nums text-light-on-surface-variant" data-design-text-token="mono-sm">{m.currentInnings === 1 ? "1st Inns" : "2nd Inns"}</span>
        </div>

        <div className="flex items-center justify-between gap-gutter-md">
          <div className="flex items-baseline gap-gutter-sm">
            <h1 id="score-total" className="font-headline text-display-lg-mobile text-light-on-surface tabular-nums" data-design-text-token="display-lg-mobile">{m.runs}/{m.wickets}</h1>
            <span id="score-overs" className="font-mono text-mono-md text-light-on-surface-variant tabular-nums" data-design-text-token="mono-md">({m.overs} ov)</span>
          </div>
          <div className="text-right">
            <p id="score-crr" className="font-mono text-mono-md text-light-on-surface tabular-nums" data-design-text-token="mono-md">CRR {m.crr}</p>
            <p id="score-req" className="font-body text-body-sm text-light-secondary tabular-nums" data-design-text-token="body-sm">
              {selectedMatchStatus === "completed"
                ? "Match complete"
                : m.currentInnings === 2 && m.target != null
                  ? (m.needRuns === 0 ? `Target ${m.target} chased!` : `Need ${m.needRuns} off ${m.remBalls}`)
                  : `${m.battingTeam} batting`}
            </p>
          </div>
        </div>

        <p className="font-body text-body-sm text-light-on-surface-variant">
          Toss: {m.tossWinner} won and chose to {m.tossDecision === "bat" ? "bat" : "bowl"} · {m.battingTeam} batting
        </p>

        {/* Batters & Bowler Strip */}
        <div className="grid grid-cols-2 gap-gutter-sm pt-gutter-xs border-t border-light-outline-variant">
          <div className="flex flex-col gap-gutter-xs">
            <div className="flex items-center justify-between gap-gutter-xs">
              <span className="font-body text-body-sm text-light-on-surface font-medium">{m.batter1}*</span>
              <span id="batter-1-score" className="font-mono text-mono-sm text-light-on-surface tabular-nums" data-design-text-token="mono-sm">{m.batter1Runs} ({m.batter1Balls})</span>
            </div>
            <div className="flex items-center justify-between gap-gutter-xs">
              <span className="font-body text-body-sm text-light-on-surface-variant">{m.batter2}</span>
              <span id="batter-2-score" className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums" data-design-text-token="mono-sm">{m.batter2Runs} ({m.batter2Balls})</span>
            </div>
          </div>
          <div className="flex flex-col justify-between pl-gutter-sm border-l border-light-outline-variant">
            <div className="flex items-center justify-between gap-gutter-xs">
              <span className="font-body text-body-sm text-light-on-surface-variant">{m.bowlerShort}</span>
              <span id="bowler-figures" className="font-mono text-mono-sm text-light-on-surface tabular-nums" data-design-text-token="mono-sm">{m.bowlerFigures}</span>
            </div>
            <div id="recent-balls-strip" className="flex items-center gap-gutter-xs pt-gutter-xs" aria-label="Last 6 deliveries">
              {m.recentBalls.map((value, idx) => (
                <span key={`${idx}-${value}`} className={`w-6 h-6 rounded-sm font-mono text-mono-sm tabular-nums inline-flex items-center justify-center ${ballChipClass(value)}`}>
                  {value}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Segmented Navigation Tabs */}
        <div data-component-id="tabs-horizontal" data-component-type="tabs" data-component-variant="horizontal" className="pt-gutter-xs">
          <div role="tablist" aria-label="Match centre sections" className="grid grid-cols-4 gap-gutter-xs p-gutter-xs rounded-full bg-light-surface-container-low border border-light-outline-variant">
            {tabs.map((t, idx) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  ref={(el) => { tabsRef.current[idx] = el; }}
                  role="tab"
                  id={`tab-${t.key}`}
                  aria-selected={active}
                  aria-controls={`panel-${t.key}`}
                  tabIndex={active ? 0 : -1}
                  data-tab={t.key}
                  onClick={() => activateTab(t.key)}
                  onKeyDown={(e) => onTabKeyDown(e, idx)}
                  className={`py-gutter-sm px-gutter-xs rounded-full font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${active ? "bg-light-primary text-light-on-primary" : "text-light-on-surface-variant hover:text-light-on-surface"}`}
                >
                  <span data-design-text-token="label-md">{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Main Content Area */}
      <main className="flex-1 px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
        {/* PANEL 1: LIVE BALL-BY-BALL FEED */}
        <section role="tabpanel" id="panel-live" aria-labelledby="tab-live" tabIndex={0} hidden={tab !== "live"} className="flex flex-col gap-gutter-md">
          {/* Quick Over Prediction Prompt */}
          <div className="rounded-md bg-light-secondary-container px-gutter-lg py-gutter-md flex items-center justify-between gap-gutter-sm">
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-title text-title-sm text-light-on-secondary-container" data-design-text-token="title-sm">Over {m.openOver + 1} prediction {m.canPredict ? "open" : "locked"}</span>
              <span className="font-body text-body-sm text-light-on-secondary-container" data-design-text-token="body-sm">Locks when ball {m.openOver + 1}.1 is bowled · +10 pts</span>
            </div>
            <button type="button" id="jump-predict-btn" onClick={() => activateTab("predict")} className="px-gutter-md py-gutter-sm rounded-full bg-light-secondary text-light-on-secondary font-label text-label-sm shrink-0 hover:bg-light-boundary transition-colors duration-state-change">
              <span data-design-text-token="label-sm">Pick bucket</span>
            </button>
          </div>

          {/* Feed Header + Replay & Boundary Graphic Demo */}
          <div className="flex items-center justify-between gap-gutter-sm">
            <h2 className="font-headline text-headline-md text-light-on-surface" data-design-text-token="headline-md">Ball-by-ball</h2>
            <div className="flex items-center gap-gutter-sm">
              <button type="button" id="demo-four-btn" onClick={() => m.previewBoundary(4)} className="px-gutter-sm py-gutter-xs rounded-sm bg-light-boundary-container text-light-on-boundary-container font-mono text-mono-sm tabular-nums hover:bg-light-boundary hover:text-light-on-boundary transition-colors duration-state-change" title="Preview 4 boundary graphic">4!</button>
              <button type="button" id="demo-six-btn" onClick={() => m.previewBoundary(6)} className="px-gutter-sm py-gutter-xs rounded-sm bg-light-primary-container text-light-on-primary font-mono text-mono-sm tabular-nums hover:bg-light-primary transition-colors duration-state-change" title="Preview 6 maximum graphic">6!</button>
              <button type="button" id="replay-demo-btn" onClick={m.replayDemo} className="inline-flex items-center gap-gutter-xs font-label text-label-sm text-light-secondary hover:text-light-boundary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-secondary rounded">
                <span className="material-symbols-outlined text-title-sm" aria-hidden="true">sync</span>
                <span data-design-text-token="label-sm">Replay</span>
              </button>
            </div>
          </div>

          {/* Boundary 4 / 6 Animated Graphic Overlay */}
          <div id="boundary-celebration" role="status" aria-live="polite" hidden={!m.boundary} className="fixed inset-x-0 top-36 z-30 flex justify-center pointer-events-none px-page-margin">
            {m.boundary && (
              <div key={m.boundary.key} id="boundary-card" className={`relative overflow-hidden rounded-lg px-gutter-xl py-gutter-lg border border-light-outline-variant flex items-center gap-gutter-md animate-boundary-pop ${m.boundary.runs === 6 ? "bg-light-primary text-light-on-primary" : "bg-light-boundary text-light-on-boundary"}`}>
                <svg id="boundary-rays" className="w-14 h-14 shrink-0 animate-ray-burst" viewBox="0 0 64 64" fill="none" aria-hidden="true">
                  <circle cx="32" cy="32" r="24" stroke="currentColor" strokeWidth="2" strokeDasharray="6 4" opacity="0.5" />
                  <path d="M32 4V12M32 52V60M4 32H12M52 32H60M12.2 12.2L17.9 17.9M46.1 46.1L51.8 51.8M51.8 12.2L46.1 17.9M17.9 46.1L12.2 51.8" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                  <text id="boundary-svg-num" x="32" y="39" textAnchor="middle" fill="currentColor" fontFamily="Fraunces, serif" fontWeight="700" fontSize="24">{m.boundary.runs}</text>
                </svg>
                <div className="flex flex-col">
                  <span id="boundary-kicker" className="font-label text-label-sm uppercase tracking-wider opacity-90" data-design-text-token="label-sm">{m.boundary.runs === 6 ? "Maximum" : "Boundary"}</span>
                  <span id="boundary-title" className="font-headline text-headline-lg-mobile" data-design-text-token="headline-lg-mobile">{m.boundary.runs === 6 ? "Six runs!" : "Four runs!"}</span>
                </div>
              </div>
            )}
          </div>

          {/* Ball Feed List */}
          <div id="ball-feed-list" className="flex flex-col gap-gutter-sm">
            {m.feed.map((ball) => (
              <article key={ball.seq} data-component-id="card-elevated" data-component-type="card" data-component-variant="elevated" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-sm">
                <header className="flex items-center justify-between gap-gutter-sm">
                  <div className="flex items-center gap-gutter-sm">
                    <span className="font-mono text-mono-md text-light-on-surface tabular-nums" data-design-text-token="mono-md">{ball.overLabel}</span>
                    <span className="font-title text-title-sm text-light-on-surface" data-design-text-token="title-sm">{ball.bowler}</span>
                  </div>
                  <div className="flex items-center gap-gutter-sm">
                    <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums" data-design-text-token="mono-sm">#{ball.seq}</span>
                    <span className={`px-gutter-sm py-gutter-xs rounded-sm font-mono text-mono-sm tabular-nums ${ballChipClass(ball.wicket ? "W" : ball.runs)}`} data-design-text-token="mono-sm">{ball.wicket ? "W" : ball.runs}</span>
                  </div>
                </header>
                <p className="font-body text-body-md text-light-on-surface-variant text-pretty" data-design-text-token="body-md">
                  {ball.commentary}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* PANEL 2: PREDICTIONS & LEADERBOARD */}
        <section role="tabpanel" id="panel-predict" aria-labelledby="tab-predict" tabIndex={0} hidden={tab !== "predict"} className="flex flex-col gap-gutter-lg">
          <article data-component-id="card-action" data-component-type="card" data-component-variant="action" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
            <header className="flex items-center justify-between gap-gutter-sm">
              <h2 className="font-headline text-headline-md text-light-on-surface" data-design-text-token="headline-md">Predict Over {m.openOver + 1}</h2>
              <span id="predict-lock-badge" className="px-gutter-sm py-gutter-xs rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-label-sm" data-design-text-token="label-sm">{!m.canPredict || m.lockedBucket ? "Locked" : "Open"}</span>
            </header>
            <p className="font-body text-body-sm text-light-on-surface-variant text-pretty" data-design-text-token="body-sm">
              One pick per over. Locks automatically when {m.openOver + 1}.1 is bowled. Exact bucket earns 10 pts; adjacent earns 3 pts.
            </p>
            <div className="grid grid-cols-3 gap-gutter-sm" role="group" aria-label={`Over ${m.openOver + 1} run buckets`}>
              {BUCKETS.map((bucket) => {
                const chosen = m.lockedBucket === bucket;
                const disabled = Boolean(m.lockedBucket) || !m.canPredict;
                return (
                  <button
                    key={bucket}
                    type="button"
                    data-bucket={bucket}
                    disabled={disabled}
                    onClick={async () => {
                      const error = await m.lockBucket(bucket);
                      if (error) setPredictError(error);
                      else setPredictError("");
                    }}
                    className={`bucket-btn py-gutter-md px-gutter-sm rounded border font-mono text-mono-md tabular-nums transition-colors duration-state-change ${chosen ? "bg-light-secondary border-light-secondary text-light-on-secondary" : "bg-light-surface-container-low border-light-outline-variant text-light-on-surface hover:bg-light-secondary-container hover:text-light-on-secondary-container"}`}
                  >
                    <span data-design-text-token="mono-md">{bucket}</span>
                  </button>
                );
              })}
            </div>
            {predictError && (
              <p role="alert" className="rounded bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">{predictError}</p>
            )}
            <p id="predict-status-msg" className="font-body text-body-sm text-light-secondary" data-design-text-token="body-sm">
              {m.lockedBucket
                ? `Your Over ${m.openOver + 1} pick (${m.lockedBucket} runs) is locked in.`
                : `Pick a bucket for Over ${m.openOver + 1}`}
            </p>
          </article>

          {/* Live Leaderboard */}
          <div className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-gutter-sm">
              <h2 className="font-headline text-headline-md text-light-on-surface" data-design-text-token="headline-md">Leaderboard</h2>
              <span className="font-body text-body-sm text-light-on-surface-variant" data-design-text-token="body-sm">Top fans · Demo match</span>
            </div>

            <div className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant divide-y divide-light-outline-variant">
              {m.leaderboard.map((row) => (
                <div key={`${row.rank}-${row.name}`} className={`px-gutter-lg py-gutter-md flex items-center justify-between gap-gutter-sm ${row.you ? "bg-light-secondary-container" : ""}`}>
                  <div className="flex items-center gap-gutter-md">
                    <span className={`w-6 font-mono text-mono-md tabular-nums ${row.you ? "text-light-on-secondary-container" : row.rank === 1 ? "text-light-primary" : "text-light-on-surface-variant"}`} data-design-text-token="mono-md">#{row.rank}</span>
                    <span className={`font-title text-title-sm ${row.you ? "text-light-on-secondary-container" : "text-light-on-surface"}`} data-design-text-token="title-sm">{row.name}</span>
                  </div>
                  <span className={`font-mono text-mono-md tabular-nums ${row.you ? "text-light-on-secondary-container" : "text-light-on-surface"}`} data-design-text-token="mono-md">{row.points} pts</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* PANEL 3: FAN CHAT */}
        <section role="tabpanel" id="panel-chat" aria-labelledby="tab-chat" tabIndex={0} hidden={tab !== "chat"} className="flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between gap-gutter-sm">
            <h2 className="font-headline text-headline-md text-light-on-surface" data-design-text-token="headline-md">Stadium chat</h2>
            <span className="font-body text-body-sm text-light-on-surface-variant" data-design-text-token="body-sm">5 msgs / 10s · AI moderated</span>
          </div>

          <div id="chat-messages" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
            {m.chat.map((msg, idx) => (
              <div key={msg.id} className={`flex flex-col gap-gutter-xs ${idx > 0 ? "pt-gutter-sm border-t border-light-outline-variant" : ""}`}>
                <div className="flex items-baseline justify-between gap-gutter-sm">
                  <span className={`font-title text-title-sm ${msg.color === "primary" ? "text-light-primary" : msg.color === "secondary" ? "text-light-secondary" : "text-light-on-surface"}`} data-design-text-token="title-sm">{msg.author}</span>
                  <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums" data-design-text-token="mono-sm">{msg.time}</span>
                </div>
                <p className="font-body text-body-md text-light-on-surface" data-design-text-token="body-md">{msg.text}</p>
              </div>
            ))}
          </div>

          <p id="chat-error-msg" role="alert" hidden={!chatError} className="rounded bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm" data-design-text-token="body-sm">{chatError}</p>

          <form id="chat-form" onSubmit={submitChat} className="flex items-end gap-gutter-sm">
            <label className="flex-1 flex flex-col gap-gutter-xs">
              <span className="sr-only">Send a message</span>
              <input id="chat-input" type="text" value={chatText} onChange={(e) => setChatText(e.target.value)} placeholder="Cheer with the stadium..." className="w-full rounded bg-light-surface-container-lowest border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:border-light-primary focus:ring-1 focus:ring-light-primary" />
            </label>
            <button data-component-id="button-icon" data-component-type="button" data-component-variant="icon" type="submit" aria-label="Send message" className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-primary text-light-on-primary shrink-0 hover:bg-light-primary-container transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary">
              <span className="material-symbols-outlined text-title-lg" aria-hidden="true">send</span>
            </button>
          </form>
        </section>

        {/* PANEL 4: ASK THE MATCH (GROUNDED AI) */}
        <section role="tabpanel" id="panel-ask" aria-labelledby="tab-ask" tabIndex={0} hidden={tab !== "ask"} className="flex flex-col gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <h2 className="font-headline text-headline-md text-light-on-surface" data-design-text-token="headline-md">Ask the match</h2>
            <p className="font-body text-body-sm text-light-on-surface-variant" data-design-text-token="body-sm">
              Type or speak your question. Answers strictly from stored match balls. Never invents stats.
            </p>
          </div>

          {/* Voice "Ask the match" controls */}
          <div className="flex items-center gap-gutter-sm">
            <button
              type="button"
              id="voice-ask-btn"
              onClick={() => m.askVoice()}
              disabled={!m.voiceSupported}
              aria-pressed={m.voiceListening}
              className={`inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-full font-label text-label-sm transition-colors disabled:opacity-50 ${m.voiceListening ? "bg-light-wicket text-light-on-wicket animate-pulse" : "bg-light-primary-container text-light-on-primary-container"}`}
              title="Speak your question"
            >
              <span className="material-symbols-outlined text-body-md" aria-hidden="true">{m.voiceListening ? "mic_off" : "mic"}</span>
              <span>{m.voiceListening ? "Listening… tap to stop" : "Voice ask"}</span>
            </button>
            <button
              type="button"
              id="voice-replay-btn"
              onClick={m.speakAnswer}
              className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-on-surface"
              title="Read the answer aloud"
            >
              <span className="material-symbols-outlined text-body-md" aria-hidden="true">{m.voiceSpeaking ? "volume_up" : "record_voice_over"}</span>
              <span>{m.voiceSpeaking ? "Speaking" : "Read aloud"}</span>
            </button>
          </div>

          {/* Quick Question Chips */}
          <div className="flex flex-wrap gap-gutter-sm">
            {ASK_QUESTIONS.map((q) => (
              <button key={q} type="button" className="ask-chip px-gutter-md py-gutter-xs rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm text-light-on-surface hover:bg-light-secondary-container hover:text-light-on-secondary-container transition-colors duration-state-change" onClick={() => { setAskInput(q); m.askQuestion(q); }}>
                {q}
              </button>
            ))}
          </div>

          <form id="ask-form" onSubmit={(e) => { e.preventDefault(); if (askInput.trim()) { m.askQuestion(askInput.trim()); setAskInput(""); } }} className="flex items-end gap-gutter-sm">
            <label className="flex-1 flex flex-col gap-gutter-xs">
              <span className="sr-only">Ask a match question</span>
              <input id="ask-input" type="text" value={askInput} onChange={(e) => setAskInput(e.target.value)} placeholder="e.g. Who is the top scorer?" className="w-full rounded bg-light-surface-container-lowest border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:border-light-secondary focus:ring-1 focus:ring-light-secondary" />
            </label>
            <button data-component-id="button-secondary" data-component-type="button" data-component-variant="secondary" type="submit" className="inline-flex items-center justify-center px-gutter-lg py-gutter-sm rounded bg-light-secondary text-light-on-secondary font-label text-label-lg shrink-0 hover:bg-light-boundary transition-colors duration-state-change">
              <span data-design-text-token="label-lg">Ask</span>
            </button>
          </form>

          {/* Grounded Answer Card */}
          <article id="ask-answer-card" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-sm">
            <header className="flex items-center justify-between gap-gutter-sm">
              <span id="ask-question-label" className="font-title text-title-sm text-light-on-surface" data-design-text-token="title-sm">{m.ask.question}</span>
              <span id="ask-grounded-badge" className={`px-gutter-sm py-gutter-xs rounded-full font-label text-label-sm ${m.ask.verdict === "verified" ? "bg-light-secondary-container text-light-on-secondary-container" : "bg-light-warning-container text-light-on-warning-container"}`} data-design-text-token="label-sm">
                {m.ask.verdict === "verified" ? "Verified data" : "Not in match data"}
              </span>
            </header>
            <p id="ask-answer-text" className="font-body text-body-md text-light-on-surface text-pretty" data-design-text-token="body-md">
              {m.ask.answer}
            </p>
          </article>
        </section>

      </main>
    </div>
  );
}
