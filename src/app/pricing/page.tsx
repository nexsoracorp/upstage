import Link from "next/link";

export const metadata = { title: "Growth Operator pricing" };

export default function Page() {
  return (
    <div className="page">
      <div className="page-title anim-enter">
        <div>
          <p className="eyebrow">Clear scope · One plan</p>
          <h1>
            Make room for <em>the next move.</em>
          </h1>
          <p className="page-lead">
            Predictable monthly allowance designed around complete, reviewable
            campaign packages—with zero hidden overages.
          </p>
        </div>
      </div>

      <div className="two-grid pricing-grid anim-enter delay-1">
        <section className="card plan-featured">
          <div className="plan-badge-row">
            <p className="eyebrow on-dark">Growth Operator</p>
            <span className="badge on-dark">Single focused plan</span>
          </div>
          <h2 className="price on-dark">
            $79<span> / month</span>
          </h2>
          <p className="on-dark-muted">
            USD, before applicable tax. Monthly recurring subscription only when
            checkout is enabled and you explicitly complete payment.
          </p>
          <ul className="check-list on-dark-list">
            <li>2 campaign creation slots per confirmed paid month</li>
            <li>12 static SVG designs total, including revisions</li>
            <li>Up to 6 designs per campaign request</li>
            <li>
              Business context, per-order offer economics, and channel copy
            </li>
            <li>
              Review, local choice edit, approve, and exact-version export
            </li>
            <li>Manual outcome recording and next decisions</li>
          </ul>
          <div className="actions">
            <Link className="button on-dark" href="/account#billing">
              <span>Check plan availability</span>
              <span className="btn-arrow" aria-hidden="true">
                ↗
              </span>
            </Link>
            <Link className="button ghost-dark" href="/sample">
              Try the free sample
            </Link>
          </div>
          <p className="micro on-dark-micro">
            This link does not charge you or activate access. Only the server
            can confirm an active paid period.
          </p>
        </section>

        <section className="card boundary-panel">
          <p className="eyebrow">Honest boundaries</p>
          <h2 className="card-title">Know what’s included—and what isn’t.</h2>
          <p>
            The free sample is a limited, offline offer-economics check. No
            account or card is needed. Saved profile access is free; new
            campaign generation requires confirmed paid access and an available
            runtime.
          </p>
          <p>
            New campaigns reserve campaign slots. Every generation or revision
            reserves design slots. Failed and interrupted requests retain these
            reservations; there are no unlimited retries. Unused allowance
            expires at period end. No automatic overage is charged.
          </p>
          <p>
            Designs are static SVG layouts with offline PNG download. This plan
            does not include video, AI product photography, automatic posting,
            ad spend, imported analytics, team seats, or managed human
            production. You review and publish manually.
          </p>
          <p>
            Existing subscriptions are not automatically converted. Use Account
            billing controls for supported billing management and historical
            files.
          </p>
          <div className="actions">
            <Link className="button secondary small" href="/terms">
              Read full terms &amp; billing scope
            </Link>
          </div>
        </section>
      </div>

      <section className="section">
        <div className="section-heading">
          <p className="eyebrow">Straight answers</p>
          <h2>Before you decide.</h2>
        </div>
        <div className="three-grid">
          <article className="card">
            <span className="step">01 / EXPECTATIONS</span>
            <h3>Are results guaranteed?</h3>
            <p>
              No. Economics are estimates from your inputs. Marketing drafts
              require review. Outcomes are entered by you, not invented or
              automatically attributed.
            </p>
          </article>
          <article className="card">
            <span className="step">02 / CANCELLATION</span>
            <h3>Can I cancel?</h3>
            <p>
              Use Manage billing in Account when available. Cancellation stops
              future renewal, not the current paid period. It does not issue an
              automatic refund.
            </p>
          </article>
          <article className="card">
            <span className="step">03 / OWNERSHIP</span>
            <h3>What can I download?</h3>
            <p>
              After exact-version approval, download an offline HTML package
              with separate channel copy, SVG/PNG designs, economics, and
              campaign data. Account records have a separate JSON export.
            </p>
          </article>
        </div>
      </section>
    </div>
  );
}
