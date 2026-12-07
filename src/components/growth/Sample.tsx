"use client";
import Link from "next/link";
import { useState } from "react";
import { EconomicsPanel, exampleProfile, defaultBrief } from "./Forms";
import { Field, Notice } from "./shared";

const presets = [
  {
    id: "ten",
    label: "10% Weekend Sale ($60)",
    price: "60",
    cost: "26",
    shipping: "0",
    fees: "0",
    ads: "12",
    discount: "10",
  },
  {
    id: "twenty",
    label: "20% Deep Promo ($60)",
    price: "60",
    cost: "26",
    shipping: "0",
    fees: "0",
    ads: "12",
    discount: "20",
  },
  {
    id: "service",
    label: "Service Package ($240)",
    price: "240",
    cost: "45",
    shipping: "0",
    fees: "8",
    ads: "40",
    discount: "15",
  },
  {
    id: "unknown",
    label: "Missing Ad Cost",
    price: "60",
    cost: "26",
    shipping: "4",
    fees: "2",
    ads: "",
    discount: "10",
  },
] as const;

export function Sample() {
  const [activePreset, setActivePreset] = useState<string>("ten");
  const [price, setPrice] = useState("60"),
    [cost, setCost] = useState("26"),
    [shipping, setShipping] = useState("0"),
    [fees, setFees] = useState("0"),
    [ads, setAds] = useState("12"),
    [discount, setDiscount] = useState("10");

  const toCents = (v: string) =>
    v.trim() === "" ? null : Math.round(Number(v) * 100);

  const applyPreset = (p: (typeof presets)[number]) => {
    setActivePreset(p.id);
    setPrice(p.price);
    setCost(p.cost);
    setShipping(p.shipping);
    setFees(p.fees);
    setAds(p.ads);
    setDiscount(p.discount);
  };

  const numericDiscount = Number.isFinite(Number(discount))
    ? Math.min(50, Math.max(0, Number(discount)))
    : 0;

  const profile = {
      ...exampleProfile,
      priceCents: toCents(price) ?? 0,
      unitCostCents: toCents(cost),
      shippingCents: toCents(shipping),
      feesCents: toCents(fees),
      adCostCents: toCents(ads),
    },
    brief = { ...defaultBrief, discountPercent: Number(discount) };

  return (
    <div className="page">
      <div className="page-title anim-enter">
        <div>
          <p className="eyebrow">Free · No account or card</p>
          <h1>
            Check the offer, <em>not your luck.</em>
          </h1>
          <p className="page-lead">
            Drag the discount or edit your per-order costs to see the exact
            volume lift required to protect profit. Starting numbers are
            fictional inputs—not observed business results.
          </p>
        </div>
        <span className="badge">Offline sample</span>
      </div>

      <Notice>
        This limited sample runs entirely in your browser and is never saved. It
        does not call an AI provider, generate a paid campaign, or activate a
        subscription.
      </Notice>

      <div
        className="preset-bar anim-enter delay-1"
        role="group"
        aria-label="Example scenarios"
      >
        <span className="preset-label">Try a scenario:</span>
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`preset-pill${activePreset === p.id ? " active" : ""}`}
            onClick={() => applyPreset(p)}
            aria-pressed={activePreset === p.id}
          >
            {p.label}
          </button>
        ))}
      </div>

      <div className="two-grid sample-grid anim-enter delay-1">
        <section className="card">
          <div className="panel-heading">
            <div>
              <p className="eyebrow compact">Step 1 · Inputs</p>
              <h2>Your assumptions</h2>
            </div>
            <span className="mono-chip">USD / order</span>
          </div>
          <p>
            Clear any cost you don’t know—unknown stays unknown. Enter{" "}
            <code>0</code> only when the cost is truly zero.
          </p>

          <div className="slider-box">
            <div className="slider-head">
              <label htmlFor="sample-discount-slider">
                Interactive discount
              </label>
              <strong className="mono">{discount || "0"}% off</strong>
            </div>
            <input
              id="sample-discount-slider"
              className="violet-range"
              type="range"
              min={0}
              max={50}
              step={1}
              value={numericDiscount}
              onChange={(e) => {
                setActivePreset("custom");
                setDiscount(e.target.value);
              }}
            />
            <div className="slider-ticks mono" aria-hidden="true">
              <span>0%</span>
              <span>10%</span>
              <span>20%</span>
              <span>30%</span>
              <span>40%</span>
              <span>50%</span>
            </div>
          </div>

          <div className="form-grid">
            {(
              [
                ["Offer price ($)", price, setPrice],
                ["Unit cost ($)", cost, setCost],
                ["Shipping ($)", shipping, setShipping],
                ["Fees ($)", fees, setFees],
                ["Ad cost per order ($)", ads, setAds],
                ["Discount (%)", discount, setDiscount],
              ] as const
            ).map(([label, value, set]) => (
              <Field label={label} key={label}>
                <input
                  type="number"
                  min={label === "Offer price ($)" ? 0.01 : 0}
                  max={label === "Discount (%)" ? 100 : 1000000}
                  step={label === "Discount (%)" ? "0.1" : "0.01"}
                  value={value}
                  onChange={(e) => {
                    setActivePreset("custom");
                    set(e.target.value);
                  }}
                  placeholder="Unknown"
                />
              </Field>
            ))}
          </div>
          <p className="micro">
            A known ad cost is needed for the volume-lift comparison. Actual
            customer acquisition costs can change with volume.
          </p>
        </section>

        <section className="card economics-card">
          <EconomicsPanel profile={profile} brief={brief} />
        </section>
      </div>

      <div className="closing" style={{ marginTop: 32 }}>
        <div className="closing-glow" aria-hidden="true" />
        <div className="closing-copy">
          <p className="eyebrow on-dark">Ready for the full workflow?</p>
          <h2>
            Turn a sound offer into <em>approved assets.</em>
          </h2>
          <p>
            Save your real business context, then check paid access. $79/month
            includes 2 campaigns and 12 static designs, up to 6 per request.
          </p>
        </div>
        <div className="closing-actions">
          <Link className="button on-dark" href="/register">
            <span>Create a free account</span>
            <span className="btn-arrow" aria-hidden="true">
              ↗
            </span>
          </Link>
          <Link className="button ghost-dark" href="/pricing">
            See plan details
          </Link>
        </div>
      </div>
    </div>
  );
}
