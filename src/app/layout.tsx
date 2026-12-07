import type { Metadata } from "next";
import Link from "next/link";
import {
  Instrument_Serif,
  JetBrains_Mono,
  Plus_Jakarta_Sans,
} from "next/font/google";
import "./globals.css";
import { Navigation } from "@/components/growth/Navigation";

const sans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-sans",
  display: "swap",
});

const serif = Instrument_Serif({
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
  variable: "--font-serif",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "NEXORA — Growth Operator", template: "%s | NEXORA" },
  description:
    "Check offer economics, review marketing copy and static designs, and record what actually happened. Growth Operator: $79/month, 2 campaigns and 12 static designs.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en-US"
      className={`${sans.variable} ${serif.variable} ${mono.variable}`}
    >
      <body>
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>
        <Navigation />
        <main id="main-content">{children}</main>
        <footer className="site-footer">
          <div className="footer-inner">
            <div className="footer-brand-col">
              <Link href="/" className="footer-brand">
                <span className="brand-mark small" aria-hidden="true">
                  <svg viewBox="0 0 32 32" fill="none">
                    <rect
                      width="32"
                      height="32"
                      rx="9"
                      fill="url(#nxFootGrad)"
                    />
                    <path
                      d="M9.5 22.5V9.5H12.7L19.3 18.2V9.5H22.5V22.5H19.3L12.7 13.8V22.5H9.5Z"
                      fill="#FFFFFF"
                    />
                    <defs>
                      <linearGradient
                        id="nxFootGrad"
                        x1="2"
                        y1="2"
                        x2="30"
                        y2="30"
                        gradientUnits="userSpaceOnUse"
                      >
                        <stop stopColor="#8B5CF6" />
                        <stop offset="1" stopColor="#4C1D95" />
                      </linearGradient>
                    </defs>
                  </svg>
                </span>
                <span>NEXORA</span>
              </Link>
              <p>
                Better offers. Reviewed drafts. Real learnings. Built with a
                calm, owner-first workflow.
              </p>
            </div>
            <nav aria-label="Footer" className="footer-nav">
              <Link href="/sample">Free sample</Link>
              <Link href="/pricing">Pricing &amp; scope</Link>
              <Link href="/workspace">Workspace</Link>
              <Link href="/account">Account access</Link>
              <Link href="/privacy">Privacy</Link>
              <Link href="/terms">Terms</Link>
            </nav>
            <p className="footer-note">
              For US business owners. USD pricing. No automatic publishing or
              performance guarantees.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
