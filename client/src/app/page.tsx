"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useMatch } from "@/components/MatchStateProvider";
import { IMAGES } from "@/lib/ipl";
import { getUser } from "@/lib/api";

export default function IntroPage() {
  const { runs, wickets, overs, crr, seq, title, openOver } = useMatch();
  const [currentUser, setCurrentUser] = useState<any | null>(null);

  useEffect(() => {
    setCurrentUser(getUser());
  }, []);

  return (
    <div className="min-h-[884px] max-w-md mx-auto bg-light-surface flex flex-col">
      <header className="bg-light-surface-container-lowest border-b border-light-outline-variant px-page-margin py-gutter-md flex items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-gutter-sm shrink-0">
          <span className="w-3 h-3 rounded-full bg-light-primary shrink-0" aria-hidden="true" />
          <span className="font-headline text-headline-md text-light-on-surface whitespace-nowrap">Krikbuzz Live</span>
        </div>
        <Link href="/match-centre" className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-light-secondary-container text-light-on-secondary-container font-label text-label-sm hover:bg-light-boundary-container transition-colors">
          <span className="w-2 h-2 rounded-full bg-light-secondary" aria-hidden="true" />
          <span>Demo Live</span>
        </Link>
      </header>

      <main className="flex-1 px-page-margin py-gutter-lg flex flex-col gap-gutter-xl">
        <figure className="rounded-lg overflow-hidden border border-light-outline-variant bg-light-surface-container-lowest">
          <img src={IMAGES.heroMatch} alt="Tata IPL T20 cricket match in progress" className="w-full h-48 object-cover" />
          <figcaption className="px-gutter-lg py-gutter-sm flex items-center justify-between gap-gutter-sm border-t border-light-outline-variant">
            <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">{title} · Live</span>
            <span className="font-label text-label-sm text-light-primary">Tata IPL T20 · Live</span>
          </figcaption>
        </figure>

        <section aria-label="Introduction" className="flex flex-col gap-gutter-md">
          <h1 className="font-headline text-display-lg-mobile text-light-on-surface text-balance">Every ball in under a second.</h1>
          <p className="font-body text-body-lg text-light-on-surface-variant text-pretty">
            A real-time mobile match centre built for matchday networks—live scores, sequence-replayed commentary, over predictions, fan chat, and data-grounded Q&amp;A in one place.
          </p>
          <div className="flex items-center gap-gutter-sm pt-gutter-xs">
            <Link href="/match-centre" className="flex-1 inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-lg">
              <span>Open live match</span>
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">arrow_forward</span>
            </Link>
            <Link href="/login" id="signin-toggle-btn" className="inline-flex items-center justify-center px-gutter-lg py-gutter-md rounded bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-lg">
              {currentUser ? "Account" : "Sign in"}
            </Link>
          </div>
        </section>

        <section aria-label="Live match now">
          <Link href="/match-centre" className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-sm">
            <header className="flex items-center justify-between gap-gutter-sm">
              <div className="flex items-center gap-gutter-sm">
                <span className="px-gutter-sm py-gutter-xs rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm">LIVE</span>
                <span className="font-title text-title-sm text-light-on-surface">{title}</span>
              </div>
              <span className="font-mono text-mono-sm text-light-secondary tabular-nums">#{seq}</span>
            </header>
            <div className="flex items-center justify-between gap-gutter-md pt-gutter-xs">
              <div className="flex items-baseline gap-gutter-sm">
                <span className="font-headline text-headline-lg-mobile text-light-on-surface tabular-nums">{runs}/{wickets}</span>
                <span className="font-mono text-mono-md text-light-on-surface-variant tabular-nums">({overs} ov)</span>
              </div>
              <span className="font-mono text-mono-sm text-light-on-surface-variant tabular-nums">CRR {crr}</span>
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant">
              Live score feed · Over {openOver + 1} prediction open
            </p>
          </Link>
        </section>

        <section aria-label="How Krikbuzz Live works" className="flex flex-col gap-gutter-md">
          <h2 className="font-headline text-headline-md text-light-on-surface">Built for matchday</h2>
          <div className="flex flex-col gap-gutter-sm">
            <article className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant overflow-hidden flex items-stretch">
              <img src={IMAGES.cricketBall} alt="Cricket ball" className="w-24 object-cover shrink-0" />
              <div className="p-gutter-lg flex flex-col gap-gutter-xs">
                <h3 className="font-title text-title-md text-light-on-surface">Zero missed deliveries</h3>
                <p className="font-body text-body-sm text-light-on-surface-variant">Every ball carries an increasing sequence ID. Drop signal and your feed replays missed balls in order before resuming live.</p>
              </div>
            </article>
            <article className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-xs">
              <h3 className="font-title text-title-md text-light-on-surface">Over-by-over predictions</h3>
              <p className="font-body text-body-sm text-light-on-surface-variant">Lock 0-5, 6-10, or 11+ runs before the over begins. Earn 10 points for an exact call, 3 for adjacent, and climb the live fan leaderboard.</p>
            </article>
            <article className="rounded-md bg-light-surface-container-lowest border border-light-outline-variant p-gutter-lg flex flex-col gap-gutter-xs">
              <h3 className="font-title text-title-md text-light-on-surface">Grounded AI &amp; moderated chat</h3>
              <p className="font-body text-body-sm text-light-on-surface-variant">One-line ball commentary and Ask the Match answers come strictly from stored match data—no invented stats, plus AI-moderated fan chat.</p>
            </article>
          </div>
        </section>
      </main>

      <footer className="px-page-margin py-gutter-lg border-t border-light-outline-variant flex items-center justify-between gap-gutter-sm">
        <span className="font-body text-body-sm text-light-on-surface-variant">Krikbuzz Live · Real-time Cricket</span>
        <Link href="/match-centre" className="font-label text-label-sm text-light-primary hover:underline">Enter demo</Link>
      </footer>
    </div>
  );
}
