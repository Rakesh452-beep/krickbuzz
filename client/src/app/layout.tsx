import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  manifest: "/manifest.json",
  title: "KRIKBUZZ LIVE — Every Ball. Every Second.",
  description: "Real-time cricket match centre with ball-by-ball AI commentary, predictions, leaderboard, fan chat and Ask the Match.",
};

export const viewport: Viewport = {
  themeColor: "#000000",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="bg-glow" aria-hidden="true" />
        {children}
      </body>
    </html>
  );
}
