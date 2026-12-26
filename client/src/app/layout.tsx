import type { Metadata, Viewport } from "next";
import "./globals.css";
import { MatchStateProvider } from "@/components/MatchStateProvider";

export const metadata: Metadata = {
  manifest: "/manifest.json",
  title: "Krikbuzz Live — Real-time Cricket",
  description:
    "A real-time mobile match centre for Tata IPL T20 — live scores, sequence-replayed commentary, over predictions, fan chat, and data-grounded Q&A.",
};

export const viewport: Viewport = {
  themeColor: "#F8F9FF",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=block"
          rel="stylesheet"
        />
      </head>
      <body className="bg-light-surface text-light-on-surface font-body antialiased">
        <MatchStateProvider>{children}</MatchStateProvider>
      </body>
    </html>
  );
}
