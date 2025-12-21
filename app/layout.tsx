import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SF 911 Live Feed",
  description: "Realtime-ish feed of SF 911 calls (Socrata + Supabase).",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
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
      </body>
    </html>
  );
}



