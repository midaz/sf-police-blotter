import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SF 911 Live Feed",
  description: "Realtime-ish feed of SF 911 calls (Socrata + Supabase).",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}


