"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function Navigation() {
  const path = usePathname();
  const items = [
    ["/sample", "Free sample"],
    ["/pricing", "Pricing"],
    ["/workspace", "Workspace"],
    ["/account", "Account"],
  ] as const;

  return (
    <header className="site-header">
      <div className="nav-inner">
        <Link href="/" className="brand" aria-label="Nexora home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 36 36" fill="none">
              <defs>
                <linearGradient
                  id="nxNavGrad"
                  x1="3"
                  y1="2"
                  x2="34"
                  y2="34"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" stopColor="#9333EA" />
                  <stop offset="52%" stopColor="#6D28D9" />
                  <stop offset="100%" stopColor="#2E1065" />
                </linearGradient>
              </defs>
              <rect width="36" height="36" rx="10" fill="url(#nxNavGrad)" />
              <rect
                x="1"
                y="1"
                width="34"
                height="34"
                rx="9"
                stroke="#E9D5FF"
                strokeOpacity="0.34"
              />
              <path
                d="M10.5 25.5V10.5H14.2L21.8 20.4V10.5H25.5V25.5H21.8L14.2 15.6V25.5H10.5Z"
                fill="#FFFFFF"
              />
              <circle cx="24" cy="12" r="1.6" fill="#DDD6FE" />
            </svg>
          </span>
          <span className="brand-wordmark">NEXORA</span>
          <span className="brand-product">Growth Operator</span>
        </Link>
        <nav aria-label="Main navigation" className="main-nav">
          {items.map(([href, label]) => (
            <Link
              key={href}
              href={href}
              aria-current={path === href ? "page" : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
        <div className="nav-cta">
          <Link className="nav-pill" href="/sample">
            Run offer check <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
