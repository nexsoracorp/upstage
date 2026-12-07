"use client";
import { useState } from "react";

type StageTab = "economics" | "package" | "approval";
type CopyChannel = "ad" | "social" | "email";

const discountScenarios = [
  {
    pct: 0,
    price: "$60.00",
    net: "$22.00",
    adCap: "$34.00",
    lift: "0%",
    liftNote: "Baseline offer — full margin preserved",
    costShare: 43,
    adShare: 20,
    profitShare: 37,
    tone: "healthy" as const,
  },
  {
    pct: 10,
    price: "$54.00",
    net: "$16.00",
    adCap: "$28.00",
    lift: "+37.5%",
    liftNote: "More orders required just to match baseline profit",
    costShare: 48,
    adShare: 22,
    profitShare: 30,
    tone: "caution" as const,
  },
  {
    pct: 20,
    price: "$48.00",
    net: "$10.00",
    adCap: "$22.00",
    lift: "+120%",
    liftNote: "Must more than double order volume to break even on profit",
    costShare: 54,
    adShare: 25,
    profitShare: 21,
    tone: "alert" as const,
  },
];

const channelSamples: Record<
  CopyChannel,
  { tag: string; headline: string; body: string; cta: string; facts: string }
> = {
  ad: {
    tag: "AD COPY · PRIMARY + HEADLINE",
    headline: "Everyday carry bag — 10% off ($54.00)",
    body: "Built around one structured main compartment. Straightforward weekend pricing at $54.00 (10% off $60.00) with every detail grounded in owner-confirmed facts.",
    cta: "Shop the offer",
    facts: "Fact #1 verified · Price computed server-side",
  },
  social: {
    tag: "SOCIAL CAPTION · LINE-STRUCTURED",
    headline: "A calmer everyday carry.",
    body: "One main compartment for daily essentials.\nWeekend offer: $54.00 (10% off $60.00).\nNo inflated scarcity—just the real numbers.",
    cta: "Explore the offer",
    facts: "Fact #1 verified · Channel-formatted caption",
  },
  email: {
    tag: "EMAIL · SUBJECT + BODY DRAFT",
    headline: "Subject: Everyday carry bag — $54.00 this weekend",
    body: "Hi there,\n\nWe are offering 10% off our Everyday carry bag ($54.00 vs. $60.00). One main compartment, clear terms, ready to review in your own email tool.",
    cta: "Learn more",
    facts: "Requires your sender footer & unsubscribe link before send",
  },
};

export function HeroShowcase() {
  const [tab, setTab] = useState<StageTab>("economics");
  const [scenarioIdx, setScenarioIdx] = useState(1);
  const [channel, setChannel] = useState<CopyChannel>("ad");

  const scenario = discountScenarios[scenarioIdx];
  const copy = channelSamples[channel];

  return (
    <div
      className="studio-stage"
      aria-label="Interactive Growth Operator workflow preview"
    >
      <div className="stage-glow" aria-hidden="true" />
      <div className="studio-frame">
        <div className="studio-chrome">
          <div className="chrome-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <span className="chrome-title">
            NEXORA STUDIO · GROWTH.CAMPAIGN.V1
          </span>
          <span className="chrome-pill">Owner review</span>
        </div>

        <div
          className="stage-tabs"
          role="tablist"
          aria-label="Workflow steps preview"
        >
          {(
            [
              ["economics", "01", "Offer math"],
              ["package", "02", "Copy & SVG"],
              ["approval", "03", "Approve & file"],
            ] as const
          ).map(([id, num, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`stage-tab${tab === id ? " active" : ""}`}
              onClick={() => setTab(id)}
            >
              <span className="stage-tab-num">{num}</span>
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="stage-body">
          {tab === "economics" && (
            <div className="stage-pane" key="economics">
              <div className="pane-head">
                <div>
                  <span className="pane-kicker">
                    PER-ORDER CONTRIBUTION CHECK
                  </span>
                  <strong>$60 offer · $26 cost · $12 ad spend</strong>
                </div>
                <div
                  className="discount-pills"
                  role="group"
                  aria-label="Try example discount"
                >
                  {discountScenarios.map((item, idx) => (
                    <button
                      key={item.pct}
                      type="button"
                      className={`mini-pill${scenarioIdx === idx ? " active" : ""}`}
                      onClick={() => setScenarioIdx(idx)}
                      aria-pressed={scenarioIdx === idx}
                    >
                      {item.pct}% off
                    </button>
                  ))}
                </div>
              </div>

              <div className="metric-trio">
                <div className="metric-box">
                  <span>Offer price</span>
                  <strong className="mono">{scenario.price}</strong>
                </div>
                <div className="metric-box">
                  <span>After-ad profit</span>
                  <strong className="mono highlight-violet">
                    {scenario.net}
                  </strong>
                </div>
                <div className={`metric-box tone-${scenario.tone}`}>
                  <span>Required order lift</span>
                  <strong className="mono">{scenario.lift}</strong>
                </div>
              </div>

              <div className="waterfall-card">
                <div className="waterfall-labels">
                  <span>Unit price composition ({scenario.price})</span>
                  <span className="mono">
                    Break-even ad cap: {scenario.adCap}
                  </span>
                </div>
                <div className="waterfall-track" aria-hidden="true">
                  <div
                    className="wf-seg wf-cost"
                    style={{ width: `${scenario.costShare}%` }}
                  />
                  <div
                    className="wf-seg wf-ad"
                    style={{ width: `${scenario.adShare}%` }}
                  />
                  <div
                    className={`wf-seg wf-profit tone-${scenario.tone}`}
                    style={{ width: `${scenario.profitShare}%` }}
                  />
                </div>
                <div className="waterfall-legend">
                  <span>
                    <i className="leg-dot cost" /> Non-ad $26
                  </span>
                  <span>
                    <i className="leg-dot ad" /> Ads $12
                  </span>
                  <span>
                    <i className={`leg-dot profit tone-${scenario.tone}`} /> Net{" "}
                    {scenario.net}
                  </span>
                </div>
                <p className="waterfall-note">{scenario.liftNote}</p>
              </div>
            </div>
          )}

          {tab === "package" && (
            <div className="stage-pane" key="package">
              <div className="pane-head">
                <div>
                  <span className="pane-kicker">CHANNEL-SPECIFIC OUTPUT</span>
                  <strong>Grounded copy + static SVG creative</strong>
                </div>
                <div
                  className="discount-pills"
                  role="group"
                  aria-label="Channel"
                >
                  {(["ad", "social", "email"] as const).map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      className={`mini-pill${channel === ch ? " active" : ""}`}
                      onClick={() => setChannel(ch)}
                      aria-pressed={channel === ch}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              </div>

              <div className="package-preview-grid">
                <div className="copy-preview-box">
                  <span className="mono-tag">{copy.tag}</span>
                  <h4>{copy.headline}</h4>
                  <p>{copy.body}</p>
                  <div className="copy-preview-foot">
                    <span className="cta-chip">{copy.cta}</span>
                    <span className="fact-chip">{copy.facts}</span>
                  </div>
                </div>
                <div className="svg-mockup-card" aria-hidden="true">
                  <div className="svg-mockup-orb" />
                  <span className="svg-mockup-brand">EXAMPLE GOODS</span>
                  <strong>
                    Everyday
                    <br />
                    carry bag
                  </strong>
                  <span className="svg-mockup-price">$54.00 · 10% off</span>
                  <span className="svg-mockup-btn">Shop the offer</span>
                  <span className="svg-mockup-meta">1080 × 1350 SVG → PNG</span>
                </div>
              </div>
            </div>
          )}

          {tab === "approval" && (
            <div className="stage-pane" key="approval">
              <div className="pane-head">
                <div>
                  <span className="pane-kicker">EXACT-VERSION GATE</span>
                  <strong>Locked hash before download</strong>
                </div>
                <span className="approved-stamp">✓ Approved v1</span>
              </div>

              <div className="approval-checklist">
                <div className="approval-row">
                  <span className="check-badge">✓</span>
                  <div>
                    <strong>SHA-256 package integrity</strong>
                    <small className="mono">ca8224bf…1204e5f0</small>
                  </div>
                </div>
                <div className="approval-row">
                  <span className="check-badge">✓</span>
                  <div>
                    <strong>Separated public vs. private files</strong>
                    <small>
                      Public copy &amp; PNGs never expose your internal unit
                      costs
                    </small>
                  </div>
                </div>
                <div className="file-pill-row">
                  <span>ad-copy.txt</span>
                  <span>social-copy.txt</span>
                  <span>email-copy.txt</span>
                  <span>design-1.png</span>
                  <span>design-2.png</span>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="studio-footer">
          <span>
            Illustrative workflow — fictional inputs, not a customer result.
          </span>
          <span className="mono">No auto-publish</span>
        </div>
      </div>
    </div>
  );
}
