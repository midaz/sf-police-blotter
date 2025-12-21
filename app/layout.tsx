import type { Metadata } from "next";
import "./globals.css";

import { Inter, JetBrains_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";

const siteUrl = "https://sfpoliceblotter.com";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "SF Police Blotter — SF 911 Live Feed",
  description: "Realtime feed of San Francisco 911 calls (powered by GPT).",
  alternates: {
    canonical: siteUrl,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    url: siteUrl,
    title: "SF Police Blotter — SF 911 Live Feed",
    description: "Realtime feed of San Francisco 911 calls (powered by GPT).",
    siteName: "SF Police Blotter",
  },
  twitter: {
    card: "summary_large_image",
    title: "SF Police Blotter — SF 911 Live Feed",
    description: "Realtime feed of San Francisco 911 calls (powered by GPT).",
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
};

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <body className={`${inter.variable} ${jetbrainsMono.variable}`}>
        {/* Prevent theme flash: default is light, but honor saved preference early */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function () {
                try {
                  var t = localStorage.getItem('theme');
                  if (t === 'dark') document.documentElement.setAttribute('data-theme','dark');
                  if (t === 'light') document.documentElement.setAttribute('data-theme','light');
                } catch (e) {}
              })();
            `,
          }}
        />
        {children}
        <Analytics />
      </body>
    </html>
  );
}



