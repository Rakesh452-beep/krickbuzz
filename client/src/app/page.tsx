'use client';
import { useEffect, useRef, useState } from 'react';
import { api, clearSession, getToken, getUser, setSession, wsUrl } from '@/lib/api';
import type { Ball, ChatMessage, LeaderboardEntry, Match, User } from '@/lib/types';

type Tab = 'feed' | 'predict' | 'leaderboard' | 'chat' | 'ask';
const MATCH_ID = 'demo';
const BUCKETS = ['0-5', '6-10', '11+'] as const;

export default function Home() {
  const [match, setMatch] = useState<Match | null>(null);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [user, setUser] = useState<User | null>(null);
  const [tab, setTab] = useState<Tab>('feed');
  const [conn, setConn] = useState<'connecting' | 'live' | 'offline'>('connecting');
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authForm, setAuthForm] = useState({ email: '', password: '', name: '' });
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [selectedBucket, setSelectedBucket] = useState<string>('0-5');
  const [predBusy, setPredBusy] = useState(false);
  const [predMsg, setPredMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [myPrediction, setMyPrediction] = useState<string | null>(null);

  const [chatText, setChatText] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState('');

  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [askBusy, setAskBusy] = useState(false);
  const [askError, setAskError] = useState('');
  const [summary, setSummary] = useState<{ title: string; highlights: string[] } | null>(null);

  const lastSeqRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const refreshLeaderboard = () => {
    api(`/matches/${MATCH_ID}/leaderboard`).then(d => setLeaderboard(d.leaderboard || [])).catch(() => {});
  };

  // Initial load
  useEffect(() => {
    setUser(getUser());
    (async () => {
      try {
        const [m, b, c, lb] = await Promise.all([
          api(`/matches/${MATCH_ID}`),
          api(`/matches/${MATCH_ID}/balls?since=0`),
          api(`/matches/${MATCH_ID}/chat`),
          api(`/matches/${MATCH_ID}/leaderboard`),
        ]);
        setMatch(m.match);
        const initial: Ball[] = b.balls || [];
        setBalls(initial);
        if (initial.length) lastSeqRef.current = initial[initial.length - 1].seq;
        setChat(c.messages || []);
        setLeaderboard(lb.leaderboard || []);
        setError('');
      } catch (e: any) {
        setError(e.message || 'Could not connect to the match server.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // PWA service worker for offline scorecard
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);

  // WebSocket with reconnect replay using last seq
  useEffect(() => {
    let closed = false;
    function connect() {
      if (closed) return;
      setConn('connecting');
      const ws = new WebSocket(wsUrl(MATCH_ID, lastSeqRef.current));
      wsRef.current = ws;
      ws.onopen = () => setConn('live');
      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.type === 'ball' && typeof data.seq === 'number') {
            if (data.seq <= lastSeqRef.current) return; // dedupe
            lastSeqRef.current = data.seq;
            setBalls(prev => [...prev, data as Ball].slice(-300));
            const b = data as Ball;
            if (b.wicket && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              try { new Notification('WICKET! Krikbuzz Live', { body: `${b.batsman} out (${b.wicketType || 'wicket'}). Score ${b.runsTotal}/${b.wicketsTotal}.`, icon: '/icon.svg' }); } catch {}
            }
            setMatch(prev => prev ? {
              ...prev,
              runs: b.runsTotal,
              wickets: b.wicketsTotal,
              striker: b.striker || prev.striker,
              nonStriker: b.nonStriker || prev.nonStriker,
              bowler: b.bowler || prev.bowler,
              score: {
                ...prev.score,
                runs: b.runsTotal,
                wickets: b.wicketsTotal,
                overs: b.overLabel,
                ballsLegal: b.isLegal ? prev.score.ballsLegal + 1 : prev.score.ballsLegal,
                runRate: b.isLegal ? +(b.runsTotal / ((prev.score.ballsLegal + 1) / 6)).toFixed(2) : prev.score.runRate,
              }
            } : prev);
          } else if (data.type === 'commentary') {
            setBalls(prev => prev.map(b => b.seq === data.seq ? { ...b, commentary: data.commentary } : b));
          } else if (data.type === 'chat' && data.message) {
            setChat(prev => [...prev, data.message].slice(-80));
          } else if (data.type === 'snapshot' && data.score) {
            setMatch(prev => prev ? { ...prev, runs: data.score.runs, wickets: data.score.wickets, currentInnings: data.score.innings, score: { ...prev.score, runs: data.score.runs, wickets: data.score.wickets, ballsLegal: data.score.ballsLegal, overs: `${Math.floor(data.score.ballsLegal/6)}.${data.score.ballsLegal%6}`, runRate: data.score.ballsLegal ? +(data.score.runs/(data.score.ballsLegal/6)).toFixed(2) : 0 } } : prev);
          } else if (data.type === 'predictions_scored' || data.type === 'prediction') {
            refreshLeaderboard();
          } else if (data.type === 'innings_summary') {
            setSummary({ title: data.title, highlights: data.highlights || [] });
          } else if (data.type === 'innings_reset') {
            setMatch(prev => prev ? { ...prev, currentInnings: data.innings, battingTeam: data.battingTeam, bowlingTeam: data.bowlingTeam, runs: 0, wickets: 0, score: { ...prev.score, runs: 0, wickets: 0, ballsLegal: 0, overs: '0.0', runRate: 0 } } : prev);
          }
        } catch {}
      };
      ws.onclose = () => {
        setConn('offline');
        if (!closed) reconnectRef.current = setTimeout(connect, 1200);
      };
      ws.onerror = () => ws.close();
    }
    connect();
    return () => {
      closed = true;
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      wsRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (tab === 'chat') chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat, tab]);

  // Prediction window derived from legal balls
  const ballsLegal = match?.score.ballsLegal ?? 0;
  const currentOver = Math.floor(ballsLegal / 6);
  const predictionOpen = ballsLegal % 6 === 0;
  const innings = match?.currentInnings ?? 1;

  async function submitAuth(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true); setAuthError('');
    try {
      const res = await api(`/auth/${authMode}`, { method: 'POST', body: authForm, token: null });
      setSession(res.token, res.user);
      setUser(res.user);
      setAuthOpen(false);
      setAuthForm({ email: '', password: '', name: '' });
      refreshLeaderboard();
    } catch (err: any) {
      setAuthError(err.message || 'Authentication failed');
    } finally { setAuthBusy(false); }
  }

  async function submitPrediction() {
    if (!user) { setAuthOpen(true); return; }
    setPredBusy(true); setPredMsg(null);
    try {
      await api(`/matches/${MATCH_ID}/predictions`, { method: 'POST', body: { innings, over: currentOver, bucket: selectedBucket } });
      setMyPrediction(selectedBucket);
      setPredMsg({ text: `Locked in: ${selectedBucket} runs for over ${currentOver + 1}.`, type: 'success' });
      refreshLeaderboard();
    } catch (err: any) {
      setPredMsg({ text: err.message || 'Could not submit prediction', type: 'error' });
    } finally { setPredBusy(false); }
  }

  async function submitChat(e: React.FormEvent) {
    e.preventDefault();
    if (!user) { setAuthOpen(true); return; }
    if (!chatText.trim()) return;
    setChatBusy(true); setChatError('');
    try {
      const res = await api(`/matches/${MATCH_ID}/chat`, { method: 'POST', body: { text: chatText.trim() } });
      setChat(prev => [...prev, res.message]);
      setChatText('');
    } catch (err: any) {
      setChatError(err.message || 'Message could not be sent');
    } finally { setChatBusy(false); }
  }

  async function askQuestion(q: string) {
    if (!q.trim()) return;
    setQuestion(q); setAskBusy(true); setAskError(''); setAnswer('');
    try {
      const res = await api(`/matches/${MATCH_ID}/ask`, { method: 'POST', body: { question: q } });
      setAnswer(res.answer);
    } catch (err: any) {
      setAskError(err.message || 'Ask the match is unavailable');
    } finally { setAskBusy(false); }
  }

  const lastBall = balls[balls.length - 1];
  const displayBalls = balls.slice().reverse();

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <a href="/" className="brand" aria-label="Krikbuzz Live home">
            <span className="brand-mark" aria-hidden="true">K</span>
            <span>KRIK<span className="accent">BUZZ</span></span>
          </a>
          <div className="top-actions">
            <span className={`conn-status ${conn === 'live' ? 'live' : ''}`} aria-live="polite">
              {conn === 'live' ? '● LIVE FEED' : conn === 'connecting' ? 'CONNECTING…' : 'RECONNECTING…'}
            </span>
            {typeof Notification !== 'undefined' && Notification.permission === 'default' && (
              <button className="btn btn-sm btn-ghost" onClick={async () => { try { await Notification.requestPermission(); } catch {} }}>Wicket alerts</button>
            )}
            {user ? (
              <>
                <span className="sb-meta" title={user.email}>{user.name}{user.role === 'admin' ? ' · ADMIN' : ''}</span>
                <button className="btn btn-sm btn-ghost" onClick={() => { clearSession(); setUser(null); }}>Log out</button>
              </>
            ) : (
              <button className="btn btn-sm btn-primary" onClick={() => setAuthOpen(true)}>Sign in</button>
            )}
          </div>
        </div>
      </header>

      <main className="shell">
        <section className="hero">
          <div className="eyebrow">LIVE CRICKET MATCH CENTRE</div>
          <h1 className="hero-title">EVERY BALL.<br /><em>EVERY SECOND.</em></h1>
          <p className="hero-sub">Real-time ball-by-ball action, AI commentary, over predictions and fan chat. Built for the phone in your hand when the whole country is watching.</p>
        </section>

        {error && <div className="alert error" role="alert">{error} <button className="link-btn" onClick={() => window.location.reload()}>Retry</button></div>}

        <section className="scoreboard" aria-label="Live scoreboard" aria-live="polite">
          <div className="sb-head">
            <div className="sb-teams">{match ? `${match.battingTeam} <span className="accent">VS</span> ${match.bowlingTeam}` : <span className="skeleton" style={{ width: 220 }} />}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="live-chip"><span className="live-dot" /> LIVE · INNINGS {match?.currentInnings ?? 1}</span>
              <span className="sb-meta">{match?.format || 'T20'} · {match?.venue || 'Krikbuzz Arena'}</span>
            </div>
          </div>
          <div className="sb-body">
            <div className="sb-score">
              {loading ? <span className="skeleton" style={{ width: 180, height: 60 }} /> : (
                <>
                  <span className="score-big">{match?.score.runs ?? 0}</span>
                  <span className="score-wkts">/{match?.score.wickets ?? 0}</span>
                </>
              )}
            </div>
            <div className="sb-stats">
              <div className="stat"><div className="stat-label">Overs</div><div className="stat-value">{match?.score.overs ?? '0.0'}</div></div>
              <div className="stat"><div className="stat-label">Run Rate</div><div className="stat-value">{match?.score.runRate ?? 0}</div></div>
              <div className="stat"><div className="stat-label">Striker</div><div className="stat-value" style={{ fontSize: 16 }}>{match?.striker || '—'}</div></div>
              <div className="stat"><div className="stat-label">Bowler</div><div className="stat-value" style={{ fontSize: 16 }}>{match?.bowler || '—'}</div></div>
            </div>
          </div>
          <div className="sb-footer">
            <span>LAST BALL: <strong className={lastBall?.wicket ? 'accent' : ''}>{lastBall ? (lastBall.wicket ? 'WICKET' : `${lastBall.runsOffBat + lastBall.extras} RUN${lastBall.runsOffBat + lastBall.extras === 1 ? '' : 'S'}`) : 'AWAITING FIRST BALL'}</strong></span>
            <span>BALLS TRACKED: <strong>{balls.length}</strong></span>
            <span>MATCH ID: <strong>{MATCH_ID}</strong></span>
          </div>
        </section>

        {summary && (
          <section className="card" style={{ marginTop: 16, borderLeft: '3px solid var(--orange)' }} aria-label="Innings summary">
            <div className="card-head"><h2 className="card-title">AI INNINGS <span className="accent">SUMMARY</span></h2><button className="btn btn-sm btn-ghost" onClick={() => setSummary(null)}>Dismiss</button></div>
            <div className="card-body">
              <div className="note" style={{ color: 'var(--text)', fontWeight: 700, marginBottom: 8 }}>{summary.title}</div>
              <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--grey)', fontSize: 13, lineHeight: 1.7 }}>
                {summary.highlights.map((h, i) => <li key={i}>{h}</li>)}
              </ul>
            </div>
          </section>
        )}

        <nav className="tabs" role="tablist" aria-label="Match sections">
          {([
            ['feed', 'BALL BY BALL'],
            ['predict', 'PREDICT'],
            ['leaderboard', `LEADERBOARD${leaderboard.length ? ` (${leaderboard.length})` : ''}`],
            ['chat', 'FAN CHAT'],
            ['ask', 'ASK THE MATCH'],
          ] as [Tab, string][]).map(([key, label]) => (
            <button key={key} role="tab" aria-selected={tab === key} className={`tab ${tab === key ? 'active' : ''}`} onClick={() => setTab(key)}>{label}</button>
          ))}
        </nav>

        <div className="grid">
          <div className="stack">
            {tab === 'feed' && (
              <section className="card" aria-label="Ball by ball commentary">
                <div className="card-head"><h2 className="card-title">BALL <span className="accent">BY BALL</span></h2><span className="card-sub">AI COMMENTARY · SEQ {lastSeqRef.current}</span></div>
                {loading ? <div className="card-body">{[1,2,3,4].map(i => <div key={i} className="skeleton" style={{ width: `${90 - i*8}%` }} />)}</div> :
                  displayBalls.length === 0 ? <div className="state"><div className="state-title">No balls yet</div>The first delivery is on its way. Stay locked in.</div> :
                  <div className="feed">
                    {displayBalls.map(b => (
                      <article key={b.seq} className="ball-row" aria-label={`Over ${b.overLabel}, ${b.runsOffBat + b.extras} runs`}>
                        <div><div className="ball-over">{b.overLabel}</div><span className="ball-seq">#{b.seq}</span></div>
                        <div>
                          <div className={`ball-commentary ${b.commentary ? '' : 'pending'}`}>{b.commentary || 'AI commentary incoming…'}</div>
                          {b.wicket ? <span className="badge badge-wicket">WICKET · {b.wicketType || 'OUT'}</span> :
                            b.runsOffBat === 6 ? <span className="badge badge-six">SIX</span> :
                            b.runsOffBat === 4 ? <span className="badge badge-four">FOUR</span> :
                            b.extraType ? <span className="badge badge-extra">{b.extraType.toUpperCase()}</span> : null}
                        </div>
                        <div className="ball-score">{b.runsTotal}/{b.wicketsTotal}</div>
                      </article>
                    ))}
                  </div>}
              </section>
            )}

            {tab === 'predict' && (
              <section className="card" aria-label="Over predictions">
                <div className="card-head"><h2 className="card-title">PREDICT THE <span className="accent">NEXT OVER</span></h2><span className="card-sub">OVER {currentOver + 1} · INNINGS {innings}</span></div>
                <div className="card-body">
                  {!predictionOpen && <div className="alert">Over {currentOver + 1} is live — predictions are locked. Next window opens at the start of the following over.</div>}
                  {predMsg && <div className={`alert ${predMsg.type === 'error' ? 'error' : 'success'}`} role="status">{predMsg.text}</div>}
                  <p className="note"><strong>How it works:</strong> Pick the runs bucket for Over {currentOver + 1} before the first ball. Exact bucket = <strong>10 pts</strong>, adjacent bucket = <strong>3 pts</strong>. One prediction per fan per over.</p>
                  <div className="pred-buckets" role="group" aria-label="Runs bucket">
                    {BUCKETS.map(b => (
                      <button key={b} className={`bucket-btn ${selectedBucket === b ? 'selected' : ''}`} disabled={!predictionOpen || predBusy} onClick={() => setSelectedBucket(b)} aria-pressed={selectedBucket === b}>{b}</button>
                    ))}
                  </div>
                  {myPrediction && <p className="note">Your current pick: <strong className="accent">{myPrediction}</strong></p>}
                  <button className="btn btn-primary" disabled={!predictionOpen || predBusy} onClick={submitPrediction}>{predBusy ? 'SUBMITTING…' : user ? 'LOCK IN PREDICTION' : 'SIGN IN TO PREDICT'}</button>
                </div>
              </section>
            )}

            {tab === 'leaderboard' && (
              <section className="card" aria-label="Prediction leaderboard">
                <div className="card-head"><h2 className="card-title">LIVE <span className="accent">LEADERBOARD</span></h2><span className="card-sub">10 PTS EXACT · 3 PTS ADJACENT</span></div>
                {leaderboard.length === 0 ? <div className="state"><div className="state-title">No predictions yet</div>Be the first to call the next over.</div> :
                  leaderboard.map(row => (
                    <div key={row.userId} className="lb-row">
                      <div className="lb-rank">#{row.rank}</div>
                      <div><div className="lb-name">{row.name}</div><div className="lb-meta">{row.predictions} prediction{row.predictions === 1 ? '' : 's'}</div></div>
                      <div className="lb-points">{row.points} <span className="lb-meta">PTS</span></div>
                    </div>
                  ))}
              </section>
            )}

            {tab === 'chat' && (
              <section className="card" aria-label="Fan chat">
                <div className="card-head"><h2 className="card-title">FAN <span className="accent">CHAT</span></h2><span className="card-sub">5 MSGS / 10S · AI MODERATED</span></div>
                <div className="chat-list" role="log" aria-live="polite">
                  {chat.length === 0 ? <div className="state"><div className="state-title">Quiet in the stands</div>Start the conversation. Keep it clean.</div> :
                    chat.map(m => (
                      <div key={m.id} className={`chat-msg ${user && m.userId === user.id ? 'mine' : ''}`}>
                        <div className="chat-meta"><span className="accent">{m.userName}</span> · {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                        {m.text}
                      </div>
                    ))}
                  <div ref={chatEndRef} />
                </div>
                {chatError && <div className="alert error" role="alert" style={{ margin: '0 18px 8px' }}>{chatError}</div>}
                <form className="input-row" onSubmit={submitChat}>
                  <input className="input" aria-label="Chat message" placeholder={user ? 'Say something to the fans…' : 'Sign in to join the chat'} value={chatText} maxLength={300} onChange={e => setChatText(e.target.value)} disabled={!user || chatBusy} />
                  <button className="btn btn-primary" type="submit" disabled={!user || chatBusy}>SEND</button>
                </form>
              </section>
            )}

            {tab === 'ask' && (
              <section className="card" aria-label="Ask the match">
                <div className="card-head"><h2 className="card-title">ASK THE <span className="accent">MATCH</span></h2><span className="card-sub">GROUNDED IN MATCH DATA</span></div>
                <div className="card-body">
                  <p className="note">Ask about score, top scorer, wickets, run rate, overs, sixes, fours or the last ball. Answers come only from stored ball data — no invented numbers.</p>
                  <div className="preset-questions" style={{ marginTop: 12 }}>
                    {['Who is the top scorer?', 'What is the current score?', 'How many wickets have fallen?', 'What is the run rate?', 'What happened on the last ball?'].map(q => (
                      <button key={q} className="chip" onClick={() => askQuestion(q)} disabled={askBusy}>{q}</button>
                    ))}
                  </div>
                  <form onSubmit={e => { e.preventDefault(); askQuestion(question); }} style={{ display: 'flex', gap: 8 }}>
                    <input className="input" aria-label="Your question about the match" placeholder="Ask anything about this match…" value={question} maxLength={300} onChange={e => setQuestion(e.target.value)} />
                    <button className="btn btn-primary" type="submit" disabled={askBusy || !question.trim()}>{askBusy ? 'THINKING…' : 'ASK'}</button>
                  </form>
                  {askError && <div className="alert error" role="alert">{askError}</div>}
                  {answer && <div className="ask-result" role="status">{answer}</div>}
                </div>
              </section>
            )}
          </div>

          <div className="stack">
            <section className="card" aria-label="Match pulse">
              <div className="card-head"><h2 className="card-title">MATCH <span className="accent">PULSE</span></h2><span className="card-sub">LIVE</span></div>
              <div className="card-body">
                <div className="stat" style={{ padding: 0, border: 'none' }}><div className="stat-label">Total Runs</div><div className="stat-value">{match?.score.runs ?? 0}</div></div>
                <div className="stat" style={{ padding: '14px 0', border: 'none', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)' }}><div className="stat-label">Wickets</div><div className="stat-value">{match?.score.wickets ?? 0}</div></div>
                <div className="stat" style={{ padding: '14px 0 0', border: 'none' }}><div className="stat-label">Overs Bowled</div><div className="stat-value">{match?.score.overs ?? '0.0'}</div></div>
                <p className="note" style={{ marginTop: 14 }}>Next prediction window opens at <strong>Over {currentOver + 1}{predictionOpen ? ' (OPEN NOW)' : ''}</strong>. Jump to <button className="link-btn" onClick={() => setTab('predict')}>Predictions</button>.</p>
              </div>
            </section>
            <section className="card" aria-label="How it works">
              <div className="card-head"><h2 className="card-title">THE <span className="accent">FORMAT</span></h2></div>
              <div className="card-body note" style={{ lineHeight: 1.7 }}>
                <p style={{ margin: '0 0 10px' }}><strong>01 / Live Feed</strong><br />Every delivery is stored with a sequence number and pushed to all fans in under a second.</p>
                <p style={{ margin: '0 0 10px' }}><strong>02 / Predict</strong><br />Call each over before it starts. 10 points for the exact bucket, 3 for an adjacent one.</p>
                <p style={{ margin: 0 }}><strong>03 / Ask</strong><br />Grounded answers from stored data only. If the data doesn&apos;t know, it says so.</p>
              </div>
            </section>
          </div>
        </div>

        <footer className="footer">
          <span>KRIK<span className="accent">BUZZ</span> LIVE · BUILT FOR EVERY BALL</span>
          <span>REALTIME · AI · FAN POWERED</span>
        </footer>
      </main>

      {authOpen && (
        <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="auth-title" onKeyDown={e => { if (e.key === 'Escape') setAuthOpen(false); }}>
          <form className="modal" onSubmit={submitAuth}>
            <h2 id="auth-title">{authMode === 'login' ? 'WELCOME BACK' : 'JOIN THE BUZZ'}</h2>
            <p>{authMode === 'login' ? 'Sign in to predict, chat and climb the leaderboard.' : 'Create your fan account to play along with every ball.'}</p>
            {authError && <div className="alert error" role="alert">{authError}</div>}
            {authMode === 'signup' && <div className="field"><label htmlFor="auth-name">Name</label><input id="auth-name" required value={authForm.name} onChange={e => setAuthForm(f => ({ ...f, name: e.target.value }))} placeholder="Your name" /></div>}
            <div className="field"><label htmlFor="auth-email">Email</label><input id="auth-email" type="email" required value={authForm.email} onChange={e => setAuthForm(f => ({ ...f, email: e.target.value }))} placeholder="you@example.com" /></div>
            <div className="field"><label htmlFor="auth-password">Password</label><input id="auth-password" type="password" required minLength={6} value={authForm.password} onChange={e => setAuthForm(f => ({ ...f, password: e.target.value }))} placeholder="At least 6 characters" /></div>
            <button className="btn btn-primary" type="submit" disabled={authBusy}>{authBusy ? 'PLEASE WAIT…' : authMode === 'login' ? 'SIGN IN' : 'CREATE ACCOUNT'}</button>
            <div style={{ textAlign: 'center' }}>
              <button type="button" className="link-btn" onClick={() => { setAuthMode(authMode === 'login' ? 'signup' : 'login'); setAuthError(''); }}>
                {authMode === 'login' ? 'NEW HERE? CREATE AN ACCOUNT' : 'ALREADY A FAN? SIGN IN'}
              </button>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 8 }} onClick={() => setAuthOpen(false)}>CLOSE</button>
          </form>
        </div>
      )}
    </>
  );
}
