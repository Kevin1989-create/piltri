import type { Metadata, Viewport } from "next";
import { Figtree, Fraunces } from "next/font/google";
import "./globals.css";
import { LaunchSplash, SPLASH_SCRIPT } from "@/components/ui/LaunchSplash";
import { AccountSync } from "@/components/ui/AccountSync";
import { PageViews } from "@/components/ui/PageViews";
import { Suspense } from "react";

export const metadata: Metadata = {
  title: { default: "Piltri — Find your Piltri.", template: "%s · Piltri" },
  description:
    "Compare locations by what matters most — cost of living, safety, lifestyle, and opportunity — before you commit to a move.",
  metadataBase: new URL("https://www.piltri.me"),
  // The logo's "P" (public/icons, 2026-11-06, on request: a proper icon
  // when adding Piltri to a phone's home screen); the manifest is
  // app/manifest.ts.
  icons: {
    icon: [{ url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: { title: "Piltri", capable: true, statusBarStyle: "default" },
};

/** The type (2026-11-28, owner: "work on all fonts ... beautiful and
 *  coherent"): Fraunces, a warm soft serif with optical sizes, for the
 *  name, titles and figures that speak; Figtree, a clean friendly sans,
 *  for everything you read and press. Served from the site itself (no
 *  request to Google), each as a CSS variable the styles use. */
const serif = Fraunces({ subsets: ["latin", "latin-ext"], axes: ["opsz", "SOFT"], style: ["normal", "italic"], variable: "--font-serif", display: "swap" });
const sans = Figtree({ subsets: ["latin", "latin-ext"], variable: "--font-sans", display: "swap" });

export const viewport: Viewport = {
  themeColor: "#FAF7F2",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The launch splash's switch is set on <html> before React loads
    // (components/ui/LaunchSplash.tsx).
    <html lang="en" suppressHydrationWarning className={`${serif.variable} ${sans.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SPLASH_SCRIPT }} />
      </head>
      <body>
        <LaunchSplash />
        <AccountSync />
        <Suspense fallback={null}>
          <PageViews />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
