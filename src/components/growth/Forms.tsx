"use client";
import { useState, type FormEvent } from "react";
import type { Brief, Profile } from "@/lib/growth/domain";
import { economics } from "@/lib/growth/economics";
import { ProductPhoto } from "./ProductPhoto";
import { Field, Notice, message, money } from "./shared";

export const exampleProfile: Profile = {
  businessName: "Example Goods",
  offerName: "Everyday carry bag",
  audience: "People looking for a practical everyday bag",
  brandVoice: "Clear and friendly",
  confirmedFacts: ["One main compartment"],
  priceCents: 6000,
  unitCostCents: 2600,
  shippingCents: 0,
  feesCents: 0,
  adCostCents: 1200,
};
export const emptyProfile: Profile = {
  businessName: "",
  offerName: "",
  audience: "",
  brandVoice: "",
  confirmedFacts: [],
  priceCents: 0,
  unitCostCents: null,
  shippingCents: null,
  feesCents: null,
  adCostCents: null,
};
export const defaultBrief: Brief = {
  goal: "Introduce this offer to the right audience",
  channels: ["social"],
  discountPercent: 0,
  designCount: 3,
};
function cents(value: string, required = false): number | null {
  if (!value.trim()) {
    if (required) throw new Error("Enter the offer price.");
    return null;
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1000000)
    throw new Error("Use a dollar amount between 0 and 1,000,000.");
  return Math.round(n * 100);
}
export function ProfileForm({
  initial,
  photoId,
  busy,
  onSave,
}: {
  initial: Profile;
  photoId?: string | null;
  busy: boolean;
  onSave: (p: Profile, photo: string | null) => Promise<void>;
}) {
  const [name, setName] = useState(initial.businessName),
    [offer, setOffer] = useState(initial.offerName),
    [audience, setAudience] = useState(initial.audience),
    [voice, setVoice] = useState(initial.brandVoice),
    [facts, setFacts] = useState(initial.confirmedFacts.join("\n")),
    [photo, setPhoto] = useState(photoId || null),
    [error, setError] = useState("");
  const [values, setValues] = useState({
    priceCents: initial.priceCents ? String(initial.priceCents / 100) : "",
    unitCostCents:
      initial.unitCostCents === null ? "" : String(initial.unitCostCents / 100),
    shippingCents:
      initial.shippingCents === null ? "" : String(initial.shippingCents / 100),
    feesCents:
      initial.feesCents === null ? "" : String(initial.feesCents / 100),
    adCostCents:
      initial.adCostCents === null ? "" : String(initial.adCostCents / 100),
  });
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      await onSave(
        {
          businessName: name.trim(),
          offerName: offer.trim(),
          audience: audience.trim(),
          brandVoice: voice.trim(),
          confirmedFacts: facts
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          priceCents: cents(values.priceCents, true)!,
          unitCostCents: cents(values.unitCostCents),
          shippingCents: cents(values.shippingCents),
          feesCents: cents(values.feesCents),
          adCostCents: cents(values.adCostCents),
        },
        photo,
      );
    } catch (e) {
      setError(message(e));
    }
  }
  return (
    <form onSubmit={submit}>
      <Field label="Business name">
        <input
          required
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your business"
        />
      </Field>
      <Field label="Offer or product">
        <input
          required
          maxLength={120}
          value={offer}
          onChange={(e) => setOffer(e.target.value)}
          placeholder="What are you promoting?"
        />
      </Field>
      <Field label="Audience">
        <textarea
          required
          maxLength={500}
          value={audience}
          onChange={(e) => setAudience(e.target.value)}
          placeholder="Who is this for?"
        />
      </Field>
      <Field label="Brand voice">
        <input
          required
          maxLength={500}
          value={voice}
          onChange={(e) => setVoice(e.target.value)}
          placeholder="For example: clear, friendly, practical"
        />
      </Field>
      <Field
        label="Confirmed facts"
        hint="One fact per line, up to 20. Only include claims you can verify; blank is allowed."
      >
        <textarea
          value={facts}
          maxLength={10019}
          onChange={(e) => setFacts(e.target.value)}
          placeholder="Materials, features, availability…"
        />
      </Field>
      <hr className="divider" />
      <h3>Per-order economics</h3>
      <p>
        USD amounts per order. Leave unknown costs blank; enter 0 only when
        there really is no cost.
      </p>
      <div className="form-grid">
        {(
          [
            ["priceCents", "Offer price"],
            ["unitCostCents", "Unit cost"],
            ["shippingCents", "Shipping cost"],
            ["feesCents", "Payment / platform fees"],
            ["adCostCents", "Advertising cost per order"],
          ] as const
        ).map(([key, label]) => (
          <Field key={key} label={`${label} ($)`}>
            <input
              type="number"
              min={key === "priceCents" ? 0.01 : 0}
              max={1000000}
              step="0.01"
              required={key === "priceCents"}
              value={values[key]}
              onChange={(e) => setValues({ ...values, [key]: e.target.value })}
              placeholder={key === "priceCents" ? "0.00" : "Unknown"}
            />
          </Field>
        ))}
      </div>
      <hr className="divider" />
      <ProductPhoto value={photo} onChange={setPhoto} disabled={busy} />
      <Notice>
        Changing your profile or photo invalidates campaign approvals. Revise
        and approve a new version before downloading.
      </Notice>
      {error && <Notice error>{error}</Notice>}
      <button className="button" disabled={busy}>
        {busy ? "Saving…" : "Save business profile"}
      </button>
    </form>
  );
}
export function BriefForm({
  initial = defaultBrief,
  busy,
  disabled,
  onSubmit,
  label = "Create campaign",
}: {
  initial?: Brief;
  busy: boolean;
  disabled?: boolean;
  onSubmit: (brief: Brief) => Promise<void>;
  label?: string;
}) {
  const [goal, setGoal] = useState(initial.goal),
    [channels, setChannels] = useState(initial.channels),
    [discount, setDiscount] = useState(String(initial.discountPercent)),
    [count, setCount] = useState(String(initial.designCount)),
    [consent, setConsent] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!channels.length) {
      setError("Choose at least one channel.");
      return;
    }
    try {
      await onSubmit({
        goal: goal.trim(),
        channels,
        discountPercent: Number(discount),
        designCount: Number(count),
      });
    } catch (e) {
      setError(message(e));
    }
  }
  return (
    <form onSubmit={submit}>
      <Field label="Campaign goal">
        <textarea
          required
          maxLength={500}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
      </Field>
      <fieldset style={{ border: 0, padding: 0, margin: "0 0 18px" }}>
        <legend style={{ fontSize: 13, fontWeight: 600 }}>Channels</legend>
        {(["ad", "social", "email"] as const).map((channel) => (
          <label className="check-row" key={channel}>
            <input
              type="checkbox"
              checked={channels.includes(channel)}
              onChange={(e) =>
                setChannels(
                  e.target.checked
                    ? [...channels, channel]
                    : channels.filter((c) => c !== channel),
                )
              }
            />
            {channel === "ad"
              ? "Ad copy"
              : channel === "social"
                ? "Social post"
                : "Email copy"}
          </label>
        ))}
      </fieldset>
      <div className="form-grid">
        <Field label="Discount (%)">
          <input
            type="number"
            required
            min={0}
            max={100}
            step="0.1"
            value={discount}
            onChange={(e) => setDiscount(e.target.value)}
          />
        </Field>
        <Field label="Static designs">
          <select value={count} onChange={(e) => setCount(e.target.value)}>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? "design" : "designs"}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <p className="micro">
        One new campaign uses a campaign slot. Each generated design, including
        revisions, uses a design slot. Failed or interrupted requests retain
        reservations. No automatic retry or overage.
      </p>
      <label className="check-row">
        <input
          type="checkbox"
          required
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
        I understand this request uses my current allowance. I’ll review all
        claims and designs before use.
      </label>
      {error && <Notice error>{error}</Notice>}
      <button className="button" disabled={busy || disabled || !consent}>
        {busy ? "Working…" : label}
      </button>
    </form>
  );
}
export function EconomicsPanel({
  profile,
  brief,
}: {
  profile: Profile;
  brief: Brief;
}) {
  let result: ReturnType<typeof economics>;
  try {
    result = economics(profile, brief);
  } catch (e) {
    return <Notice error>{message(e)}</Notice>;
  }
  const rows: [string, number | null | undefined, boolean?][] = [
    ["Original offer price", result.originalPriceCents],
    ["Discounted price", result.discountedPriceCents, true],
    ["Known non-ad costs", result.knownCostCents],
    ["Contribution before discount", result.beforeDiscountContributionCents],
    ["Contribution after discount", result.afterDiscountContributionCents],
    ["After ads · before discount", result.beforeDiscountAfterAdCents],
    ["After ads · after discount", result.afterDiscountAfterAdCents, true],
    ["Break-even ad cost per order", result.breakEvenAdCostCents],
  ];

  const liftTone =
    result.afterDiscountAfterAdCents !== null &&
    result.afterDiscountAfterAdCents <= 0
      ? "alert"
      : result.requiredVolumeLiftPercent === null
        ? "neutral"
        : result.requiredVolumeLiftPercent >= 50
          ? "caution"
          : "healthy";

  const baseScale = Math.max(1, result.originalPriceCents);
  const share = (v: number | null) =>
    v === null || v <= 0 ? 0 : Math.min(100, Math.round((v / baseScale) * 100));

  const beforeCostW = share(result.knownCostCents);
  const beforeAdW = share(profile.adCostCents);
  const beforeNetW = share(result.beforeDiscountAfterAdCents);
  const afterNetW = share(result.afterDiscountAfterAdCents);
  const discountW = share(result.discountCents);

  return (
    <section className="economics">
      <div className="panel-heading">
        <div>
          <p className="eyebrow compact">Offer check · Estimates only</p>
          <h3>What does the discount change?</h3>
        </div>
        <span className={`tone-badge tone-${liftTone}`}>
          {liftTone === "alert"
            ? "Unprofitable"
            : liftTone === "caution"
              ? "Steep lift"
              : liftTone === "neutral"
                ? "Incomplete"
                : "Positive margin"}
        </span>
      </div>

      <div className={`lift-callout tone-${liftTone}`}>
        <span className="lift-kicker">REQUIRED ORDER LIFT TO MATCH PROFIT</span>
        <p className="big-result mono">
          {result.requiredVolumeLiftPercent === null
            ? "Unknown"
            : `+${new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(result.requiredVolumeLiftPercent)}%`}
        </p>
        <p className="micro">
          More orders needed to preserve total contribution after ads. Not a
          sales forecast.
        </p>
      </div>

      {result.complete && (
        <div
          className="econ-bars"
          aria-label="Before and after margin comparison"
        >
          <div className="econ-bar-row">
            <div className="econ-bar-meta">
              <span>Before discount ({money(result.originalPriceCents)})</span>
              <strong className="mono">
                Net {money(result.beforeDiscountAfterAdCents)}
              </strong>
            </div>
            <div className="econ-track" aria-hidden="true">
              <div className="eb-cost" style={{ width: `${beforeCostW}%` }} />
              <div className="eb-ad" style={{ width: `${beforeAdW}%` }} />
              <div className="eb-net" style={{ width: `${beforeNetW}%` }} />
            </div>
          </div>

          <div className="econ-bar-row">
            <div className="econ-bar-meta">
              <span>After discount ({money(result.discountedPriceCents)})</span>
              <strong className={`mono tone-text-${liftTone}`}>
                Net {money(result.afterDiscountAfterAdCents)}
              </strong>
            </div>
            <div className="econ-track" aria-hidden="true">
              <div className="eb-cost" style={{ width: `${beforeCostW}%` }} />
              <div className="eb-ad" style={{ width: `${beforeAdW}%` }} />
              <div
                className={`eb-net tone-${liftTone}`}
                style={{ width: `${afterNetW}%` }}
              />
              {discountW > 0 && (
                <div className="eb-disc" style={{ width: `${discountW}%` }} />
              )}
            </div>
          </div>

          <div className="econ-legend">
            <span>
              <i className="leg-dot cost" /> Non-ad costs
            </span>
            <span>
              <i className="leg-dot ad" /> Ad spend
            </span>
            <span>
              <i className={`leg-dot profit tone-${liftTone}`} /> Net
              contribution
            </span>
            {discountW > 0 && (
              <span>
                <i className="leg-dot disc" /> Discount given away
              </span>
            )}
          </div>
        </div>
      )}

      <dl>
        {rows.map(([label, value, highlight]) => (
          <div
            key={label}
            className={highlight ? "econ-row-strong" : undefined}
          >
            <dt>{label}</dt>
            <dd className="mono">{money(value)}</dd>
          </div>
        ))}
      </dl>

      <Notice>{result.recommendation}</Notice>
      {result.missingCosts.length > 0 && (
        <p className="micro">
          Missing costs: {result.missingCosts.join(", ")}. Complete these before
          relying on the comparison.
        </p>
      )}
      {result.warnings.map((warning, i) => (
        <p className="micro" key={i}>
          {warning}
        </p>
      ))}
      <p className="micro">
        Based on your per-order inputs. Excludes unentered costs, taxes and
        fixed overhead. These are not amounts charged by Nexora.
      </p>
    </section>
  );
}
