"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { api, clearSession, getUser, setSession } from "@/lib/api";

type Mode = "login" | "signup";

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [currentUser, setCurrentUser] = useState<any | null>(null);

  useEffect(() => {
    const saved = getUser();
    if (saved?.email) {
      setCurrentUser(saved);
      setEmail(saved.email);
    }
  }, []);

  function switchMode(next: Mode) {
    setMode(next);
    setOtpSent(false);
    setCode("");
    setError("");
    setNotice("");
  }

  async function handleRequestOtp(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await api("/auth/request-otp", {
        method: "POST",
        body: { email: email.trim(), purpose: mode, ...(mode === "signup" && !currentUser ? { name: name.trim() } : {}) },
      });
      setOtpSent(true);
      setNotice(data.message || "OTP sent to your email. Check your inbox.");
    } catch (err: any) {
      setError(err.message || "Could not send OTP.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await api("/auth/verify-otp", {
        method: "POST",
        body: {
          email: email.trim(),
          code: code.trim(),
          purpose: mode,
          ...(mode === "signup" && !currentUser ? { name: name.trim() } : {}),
        },
      });
      setSession(data.token, data.user);
      setCurrentUser(data.user);
      setOtpSent(false);
      setCode("");
      setNotice("");
    } catch (err: any) {
      setError(err.message || "Could not verify OTP.");
    } finally {
      setBusy(false);
    }
  }

  function handleSignOut() {
    clearSession();
    setCurrentUser(null);
    setOtpSent(false);
    setCode("");
    setNotice("");
  }

  return (
    <div className="min-h-[884px] max-w-md mx-auto bg-light-surface flex flex-col">
      <header className="bg-light-surface-container-lowest border-b border-light-outline-variant px-page-margin py-gutter-md flex items-center justify-between gap-gutter-sm">
        <Link href="/" className="flex items-center gap-gutter-sm shrink-0">
          <span className="w-3 h-3 rounded-full bg-light-primary shrink-0" aria-hidden="true" />
          <span className="font-headline text-headline-md text-light-on-surface whitespace-nowrap">Krikbuzz Live</span>
        </Link>
        <Link href="/match-centre" className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-label-sm">
          <span className="w-2 h-2 rounded-full bg-light-secondary" aria-hidden="true" />
          <span>Match Centre</span>
        </Link>
      </header>

      <main className="flex-1 px-page-margin py-gutter-lg flex flex-col gap-gutter-xl">
        <div className="flex flex-col gap-gutter-sm">
          <h1 className="font-headline text-display-lg-mobile text-light-on-surface">Sign in to Krikbuzz</h1>
          <p className="font-body text-body-lg text-light-on-surface-variant">
            Use email OTP to sign in or create a fan account, then lock over predictions and chat with the stadium.
          </p>
        </div>

        <section id="auth-card" aria-label="Fan sign in" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
          {currentUser ? (
            <div className="flex flex-col gap-gutter-sm">
              <p className="font-body text-body-md text-light-secondary">
                Signed in as <strong>{currentUser.name}</strong> ({currentUser.email}).
              </p>
              <Link href="/match-centre" className="w-full inline-flex items-center justify-center py-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-lg">
                Open live match
              </Link>
              <button type="button" onClick={handleSignOut} className="w-full py-gutter-sm rounded border border-light-outline-variant font-label text-label-md text-light-on-surface-variant">
                Sign out
              </button>
            </div>
          ) : (
            <>
              <div className="flex rounded bg-light-surface-container-low p-gutter-xs border border-light-outline-variant">
                {(["login", "signup"] as Mode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => switchMode(m)}
                    className={`flex-1 py-gutter-sm rounded font-label text-label-md transition-colors ${mode === m ? "bg-light-primary text-light-on-primary" : "text-light-on-surface-variant"}`}
                  >
                    {m === "login" ? "Sign in" : "Sign up"}
                  </button>
                ))}
              </div>

              {error && <p role="alert" className="rounded bg-light-error-container text-light-on-error-container px-gutter-md py-gutter-sm font-body text-body-sm">{error}</p>}
              {notice && <p className="rounded bg-light-secondary-container text-light-on-secondary-container px-gutter-md py-gutter-sm font-body text-body-sm">{notice}</p>}
              {!otpSent ? (
                <form id="intro-auth-form" onSubmit={handleRequestOtp} className="flex flex-col gap-gutter-sm">
                  {mode === "signup" && (
                    <label className="flex flex-col gap-gutter-xs">
                      <span className="font-label text-label-md text-light-on-surface">Name</span>
                      <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className="w-full rounded bg-light-surface border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface" />
                    </label>
                  )}
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md text-light-on-surface">Email</span>
                    <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="fan@krikbuzz.live" className="w-full rounded bg-light-surface border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-md text-light-on-surface" />
                  </label>
                  <button type="submit" disabled={busy} className="mt-gutter-xs w-full py-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-60">
                    {busy ? "Sending OTP..." : "Send OTP to email"}
                  </button>
                </form>
              ) : (
                <form id="intro-otp-form" onSubmit={handleVerifyOtp} className="flex flex-col gap-gutter-sm">
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span className="font-body text-body-sm text-light-on-surface-variant">Code sent to {email}</span>
                    <button type="button" onClick={() => { setOtpSent(false); setNotice(""); }} className="font-label text-label-sm text-light-primary hover:underline">Change</button>
                  </div>
                  <label className="flex flex-col gap-gutter-xs">
                    <span className="font-label text-label-md text-light-on-surface">6-digit OTP</span>
                    <input type="text" inputMode="numeric" autoComplete="one-time-code" required maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="123456" className="w-full rounded bg-light-surface border border-light-outline-variant px-gutter-md py-gutter-sm font-mono text-mono-md tracking-widest text-light-on-surface" />
                  </label>
                  <button type="submit" disabled={busy || code.length < 4} className="w-full py-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-60">
                    {busy ? "Verifying..." : "Verify & continue"}
                  </button>
                  <button type="button" disabled={busy} onClick={() => handleRequestOtp()} className="w-full py-gutter-sm rounded border border-light-outline-variant font-label text-label-md text-light-on-surface-variant disabled:opacity-60">
                    Resend OTP
                  </button>
                </form>
              )}
            </>
          )}
        </section>
      </main>

      <footer className="px-page-margin py-gutter-lg border-t border-light-outline-variant flex items-center justify-between gap-gutter-sm">
        <span className="font-body text-body-sm text-light-on-surface-variant">Krikbuzz Live · Real-time Cricket</span>
        <Link href="/match-centre" className="font-label text-label-sm text-light-primary hover:underline">Enter demo</Link>
      </footer>
    </div>
  );
}
