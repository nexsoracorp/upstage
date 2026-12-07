import Link from "next/link";
import { HeroShowcase } from "@/components/growth/HeroShowcase";

export default function Home() {
  return (
    <div className="landing-shell">
      <section className="hero-band">
        <div className="hero-aurora" aria-hidden="true" />
        <div className="hero page">
          <div className="hero-copy anim-enter">
            <p className="eyebrow">
              <span className="dot" /> Growth Operator · US-first workflow
            </p>
            <h1>
              Make your next
              <br />
              offer <em>make sense.</em>
            </h1>
            <p className="lead">
              Check the real per-order margin before discounting. Build
              channel-ready copy and static designs grounded in your confirmed
              facts—then approve every word before it leaves your hands.
            </p>
            <div className="actions">
              <Link className="button" href="/sample">
                <span>Try the free sample</span>
                <span className="btn-arrow" aria-hidden="true">
                  ↗
                </span>
              </Link>
              <Link className="button secondary" href="/pricing">
                See the $79 plan
              </Link>
            </div>
            <div className="trust-row">
              <span>No account or card for sample</span>
              <span>Static SVG → PNG exports</span>
              <span>Owner-approved only</span>
            </div>
          </div>
          <div className="hero-visual anim-enter delay-1">
            <HeroShowcase />
          </div>
        </div>
      </section>

      <section className="scope-wrap">
        <div className="scope-strip anim-enter delay-2">
          <div>
            <span className="scope-label">TRANSPARENT PLAN</span>
            <strong>
              $79<span>/month</span>
            </strong>
            <small>USD before applicable tax</small>
          </div>
          <div>
            <span className="scope-label">CAMPAIGN CADENCE</span>
            <strong>2 campaigns</strong>
            <small>Per confirmed paid monthly period</small>
          </div>
          <div>
            <span className="scope-label">STATIC CREATIVE</span>
            <strong>12 static designs</strong>
            <small>Up to 6 SVG layouts per request</small>
          </div>
          <div>
            <span className="scope-label">CONTROL BOUNDARY</span>
            <strong>You approve</strong>
            <small>Download files and publish yourself</small>
          </div>
        </div>
      </section>

      <section className="page section">
        <div className="section-heading">
          <p className="eyebrow">Less noise · A complete loop</p>
          <h2>
            Know why you’re making
            <br />
            <em>the next move.</em>
          </h2>
          <p className="section-sub">
            One disciplined workflow from unit economics to downloadable files
            and honest post-campaign review.
          </p>
        </div>

        <div className="three-grid">
          <article className="card feature-card">
            <div className="card-art" aria-hidden="true">
              <svg viewBox="0 0 280 116" fill="none">
                <rect width="280" height="116" rx="14" fill="#1A1033" />
                <rect
                  x="18"
                  y="20"
                  width="92"
                  height="8"
                  rx="4"
                  fill="#A78BFA"
                  fillOpacity="0.4"
                />
                <rect
                  x="18"
                  y="42"
                  width="244"
                  height="16"
                  rx="6"
                  fill="#2E1B5B"
                />
                <rect
                  x="18"
                  y="42"
                  width="106"
                  height="16"
                  rx="6"
                  fill="#6D28D9"
                />
                <rect
                  x="128"
                  y="42"
                  width="52"
                  height="16"
                  rx="6"
                  fill="#A855F7"
                />
                <rect
                  x="184"
                  y="42"
                  width="78"
                  height="16"
                  rx="6"
                  fill="#34D399"
                />
                <rect
                  x="18"
                  y="70"
                  width="244"
                  height="16"
                  rx="6"
                  fill="#2E1B5B"
                />
                <rect
                  x="18"
                  y="70"
                  width="118"
                  height="16"
                  rx="6"
                  fill="#6D28D9"
                />
                <rect
                  x="140"
                  y="70"
                  width="56"
                  height="16"
                  rx="6"
                  fill="#A855F7"
                />
                <rect
                  x="200"
                  y="70"
                  width="40"
                  height="16"
                  rx="6"
                  fill="#FBBF24"
                />
                <text
                  x="18"
                  y="102"
                  fill="#DDD6FE"
                  fontSize="9"
                  fontFamily="monospace"
                >
                  $22.00 → $16.00 · +37.5% LIFT NEEDED
                </text>
              </svg>
            </div>
            <span className="step">01 / OFFER ECONOMICS</span>
            <h3>Start with the real math.</h3>
            <p>
              Bring your price, known costs, and ad spend per order. Compare a
              discount against contribution margin—not vanity revenue—while
              keeping unknown costs honestly blank.
            </p>
          </article>

          <article className="card feature-card">
            <div className="card-art" aria-hidden="true">
              <svg viewBox="0 0 280 116" fill="none">
                <rect width="280" height="116" rx="14" fill="#1A1033" />
                <rect
                  x="18"
                  y="18"
                  width="148"
                  height="80"
                  rx="10"
                  fill="#26174A"
                  stroke="#7C3AED"
                  strokeOpacity="0.45"
                />
                <rect
                  x="30"
                  y="30"
                  width="52"
                  height="7"
                  rx="3.5"
                  fill="#C4B5FD"
                />
                <rect
                  x="30"
                  y="46"
                  width="116"
                  height="6"
                  rx="3"
                  fill="#EDE9FE"
                  fillOpacity="0.7"
                />
                <rect
                  x="30"
                  y="58"
                  width="96"
                  height="6"
                  rx="3"
                  fill="#EDE9FE"
                  fillOpacity="0.45"
                />
                <rect
                  x="30"
                  y="74"
                  width="64"
                  height="14"
                  rx="5"
                  fill="#7C3AED"
                />
                <rect
                  x="178"
                  y="18"
                  width="84"
                  height="80"
                  rx="10"
                  fill="url(#nxCardSvg)"
                />
                <circle
                  cx="246"
                  cy="34"
                  r="22"
                  fill="#E9D5FF"
                  fillOpacity="0.22"
                />
                <rect
                  x="190"
                  y="64"
                  width="52"
                  height="7"
                  rx="3.5"
                  fill="#FFFFFF"
                />
                <rect
                  x="190"
                  y="76"
                  width="38"
                  height="10"
                  rx="4"
                  fill="#DDD6FE"
                />
                <defs>
                  <linearGradient
                    id="nxCardSvg"
                    x1="178"
                    y1="18"
                    x2="262"
                    y2="98"
                    gradientUnits="userSpaceOnUse"
                  >
                    <stop stopColor="#7C3AED" />
                    <stop offset="1" stopColor="#3B0764" />
                  </linearGradient>
                </defs>
              </svg>
            </div>
            <span className="step">02 / REVIEW &amp; APPROVE</span>
            <h3>Keep the final say.</h3>
            <p>
              Generate ad, social, and email copy alongside static SVG layouts
              assembled from your confirmed facts. Adjust presentation choices
              locally, then lock an exact SHA-256 version before download.
            </p>
          </article>

          <article className="card feature-card">
            <div className="card-art" aria-hidden="true">
              <svg viewBox="0 0 280 116" fill="none">
                <rect width="280" height="116" rx="14" fill="#1A1033" />
                <path
                  d="M28 84C68 80 94 64 134 54C172 44 206 34 252 24"
                  stroke="#A855F7"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
                <circle cx="28" cy="84" r="5" fill="#DDD6FE" />
                <circle cx="134" cy="54" r="5" fill="#C4B5FD" />
                <circle cx="252" cy="24" r="6" fill="#34D399" />
                <rect
                  x="18"
                  y="20"
                  width="96"
                  height="22"
                  rx="6"
                  fill="#26174A"
                  stroke="#8B5CF6"
                  strokeOpacity="0.4"
                />
                <text
                  x="28"
                  y="34"
                  fill="#EDE9FE"
                  fontSize="8.5"
                  fontFamily="monospace"
                >
                  MANUAL OUTCOME
                </text>
                <text
                  x="18"
                  y="102"
                  fill="#C4B5FD"
                  fontSize="9"
                  fontFamily="monospace"
                >
                  ORDERS · SPEND · NEXT DECISION
                </text>
              </svg>
            </div>
            <span className="step">03 / HONEST LEARNING</span>
            <h3>Close the loop without hype.</h3>
            <p>
              Record what you actually used—orders, revenue, spend, and your
              next decision. Unmeasured fields stay blank, and structured
              context carries forward to your next campaign.
            </p>
          </article>
        </div>
      </section>

      <section className="page section compact-top">
        <div className="audience-band">
          <div className="audience-intro">
            <p className="eyebrow">One offer · Three focused owner profiles</p>
            <h2>
              Built for owners who sell <em>real offers.</em>
            </h2>
            <p>
              Same disciplined campaign workflow—adapted to how you sell,
              without forcing you into bloated agency software.
            </p>
          </div>
          <div className="audience-list">
            <div className="audience-item">
              <span className="audience-tag">01 · INDEPENDENT STORES</span>
              <strong>SKU promotions without silent margin erosion</strong>
              <p>
                Check discount impact against product, shipping, fee, and ad
                costs before launching weekend or seasonal promos.
              </p>
            </div>
            <div className="audience-item">
              <span className="audience-tag">02 · MONETIZED CREATORS</span>
              <strong>Faster relaunch prep for existing paid offers</strong>
              <p>
                Keep confirmed offer details in one place and produce consistent
                email, social, and ad packages ready for your review.
              </p>
            </div>
            <div className="audience-item">
              <span className="audience-tag">03 · SMALL SERVICES</span>
              <strong>Focused booking and consultation campaigns</strong>
              <p>
                Spend less time assembling promo copy and static visuals across
                channels while staying in complete control of claims.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="page section compact-top">
        <div className="clarity-grid">
          <div className="card clarity-card positive">
            <p className="eyebrow">What Growth Operator delivers</p>
            <h3>Clear, reviewable campaign packages</h3>
            <ul className="check-list">
              <li>Deterministic per-order offer economics in USD cents</li>
              <li>Owner-confirmed business profile and fact library</li>
              <li>Structured ad, social, and email copy per channel</li>
              <li>Static SVG designs with offline browser PNG conversion</li>
              <li>Exact-version approval with SHA-256 package lock</li>
              <li>Manual outcome log and structured next-step decisions</li>
            </ul>
          </div>
          <div className="card clarity-card boundary">
            <p className="eyebrow">Deliberately excluded</p>
            <h3>No black-box automation or invented claims</h3>
            <ul className="cross-list">
              <li>No automatic ad buying, social posting, or email sending</li>
              <li>
                No fabricated sales forecasts, ROAS claims, or vanity scores
              </li>
              <li>No AI-hallucinated product photography or long-form video</li>
              <li>
                No silent overage charges or unlimited retry billing traps
              </li>
              <li>No external account passwords or autonomous browser bots</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="page">
        <div className="closing">
          <div className="closing-glow" aria-hidden="true" />
          <div className="closing-copy">
            <p className="eyebrow on-dark">A clearer starting point</p>
            <h2>
              Test your real numbers <em>before you commit.</em>
            </h2>
            <p>
              Run the offline offer-economics sample right in your browser. See
              what a discount actually costs your contribution margin—no
              account, no card, and no saved data required.
            </p>
          </div>
          <div className="closing-actions">
            <Link className="button on-dark" href="/sample">
              <span>Explore the free sample</span>
              <span className="btn-arrow" aria-hidden="true">
                ↗
              </span>
            </Link>
            <Link className="button ghost-dark" href="/pricing">
              Review $79 plan scope
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
