'use client'
import { useState, type FormEvent } from 'react'
import Image from 'next/image'
import type {
  GrowthCampaign,
  GrowthOutcome,
  GrowthRequest,
  GrowthDecision,
} from '@/lib/growth/service'
import { ChoiceEditor } from './ChoiceEditor'
import { EconomicsPanel } from './Forms'
import { Field, Notice, download, message, money } from './shared'
export function CampaignReview({
  campaign,
  currentProfileVersion,
  canEditInPaidPeriod,
  busy,
  command,
}: {
  campaign: GrowthCampaign
  currentProfileVersion: number
  canEditInPaidPeriod: boolean
  busy: boolean
  command: (input: GrowthRequest) => Promise<void>
}) {
  const [checked, setChecked] = useState(false),
    [error, setError] = useState(''),
    [downloading, setDownloading] = useState(false)
  const current = campaign.profileVersion === currentProfileVersion,
    editable =
      current &&
      (campaign.status === 'draft' || campaign.status === 'approved'),
    approved =
      current &&
      campaign.status === 'approved' &&
      campaign.approvedVersion === campaign.version
  async function exportPackage() {
    setDownloading(true)
    setError('')
    try {
      await download(
        `/api/growth/${encodeURIComponent(campaign.id)}/export?version=${campaign.version}`,
        `campaign-${campaign.id}-v${campaign.version}.html`,
      )
    } catch (e) {
      setError(message(e))
    } finally {
      setDownloading(false)
    }
  }
  return (
    <div className="stack">
      <section className="card">
        <div className="panel-heading">
          <div>
            <p className="eyebrow" style={{ marginBottom: 8 }}>
              Campaign · Version {campaign.version}
            </p>
            <h2>{campaign.brief.goal}</h2>
          </div>
          <span className="badge">{campaign.status}</span>
        </div>
        <p className="micro">
          Created {new Date(campaign.createdAt).toLocaleDateString('en-US')} ·
          Profile v{campaign.profileVersion} · {campaign.brief.designCount}{' '}
          static designs requested
        </p>
        {!current && (
          <Notice error>
            Your profile changed. This package is out of date. Revise it with
            the current profile before approval or download.
          </Notice>
        )}
        {campaign.status === 'running' && (
          <Notice>
            Generation is in progress. Use Refresh status to check it;
            refreshing does not start another request.
          </Notice>
        )}
        {campaign.status === 'failed' && (
          <Notice error>
            This request did not finish.{' '}
            {campaign.errorCode ? `Reference: ${campaign.errorCode}. ` : ''}Its
            allowance reservation is retained. Review your remaining quota
            before making a new request.
          </Notice>
        )}
        {campaign.status === 'cancelled' && (
          <Notice>
            This campaign is canceled. Existing reservations are retained.
          </Notice>
        )}
        {campaign.draft && (
          <>
            {editable &&
              (canEditInPaidPeriod ? (
                <ChoiceEditor
                  draft={campaign.draft}
                  disabled={busy}
                  onSave={(choices) =>
                    command({
                      action: 'edit',
                      id: campaign.id,
                      version: campaign.version,
                      choices,
                    })
                  }
                />
              ) : (
                <Notice>
                  Local edits require this campaign’s current paid period.
                </Notice>
              ))}
            <h3>Channel copy</h3>
            {campaign.draft.copy.map((copy) => (
              <article key={copy.id} className="copy-card">
                <span className="eyebrow">{copy.channel}</span>
                <h3>{copy.headline}</h3>
                <p>{copy.body}</p>
                <strong style={{ fontSize: 13 }}>{copy.cta}</strong>
                <p className="micro">
                  {copy.factIndices.length
                    ? `Uses confirmed facts: ${copy.factIndices.map((i) => i + 1).join(', ')}`
                    : 'No factual claims supplied; neutral copy only.'}
                </p>
              </article>
            ))}
            <h3 style={{ marginTop: 28 }}>Static design previews</h3>
            <p>
              Review product accuracy, offer price, legibility, and rights
              before approval. Static SVG layouts—not AI-generated product
              photography.
            </p>
            <div className="design-grid">
              {campaign.draft.assets.map((asset, i) => (
                <figure key={asset.id}>
                  {/* Inline SVG is isolated as an image, never injected into the DOM. */}
                  <Image
                    unoptimized
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(asset.svg)}`}
                    alt={`Campaign design ${i + 1}: ${campaign.profile.offerName}`}
                    width={asset.width}
                    height={asset.height}
                  />
                  <figcaption>
                    {asset.filename} · {asset.width} × {asset.height}
                  </figcaption>
                </figure>
              ))}
            </div>
            {campaign.draft.warnings.map((w, i) => (
              <Notice key={i}>{w}</Notice>
            ))}
            <hr className="divider" />
            <EconomicsPanel profile={campaign.profile} brief={campaign.brief} />
            <hr className="divider" />
            {approved ? (
              <>
                <Notice>
                  Version {campaign.version} is approved. The download contains
                  copy, SVG designs, assumptions, and campaign data for manual
                  use.
                </Notice>
                {campaign.approvedHash && (
                  <p className="micro">
                    Approved package fingerprint:{' '}
                    <code>{campaign.approvedHash}</code>
                  </p>
                )}
                <button
                  className="button"
                  onClick={exportPackage}
                  disabled={downloading || busy}
                >
                  {downloading
                    ? 'Preparing download…'
                    : 'Download approved package'}
                </button>
              </>
            ) : (
              <>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => setChecked(e.target.checked)}
                    disabled={!current || busy}
                  />
                  I reviewed the exact copy, static designs, claims, economics,
                  and permissions in version {campaign.version}. I approve this
                  package for manual use.
                </label>
                <button
                  className="button"
                  disabled={
                    !checked || !current || busy || campaign.status !== 'draft'
                  }
                  onClick={async () => {
                    setError('')
                    try {
                      await command({
                        action: 'approve',
                        id: campaign.id,
                        version: campaign.version,
                      })
                      setChecked(false)
                    } catch (e) {
                      setError(message(e))
                    }
                  }}
                >
                  Approve version {campaign.version}
                </button>
              </>
            )}
            {error && <Notice error>{error}</Notice>}
          </>
        )}
        {['draft', 'failed'].includes(campaign.status) && (
          <div className="actions">
            <button
              className="text-button"
              disabled={busy}
              onClick={async () => {
                if (
                  !window.confirm(
                    'Cancel this campaign? Reserved campaign and design allowance is not restored.',
                  )
                )
                  return
                setError('')
                try {
                  await command({
                    action: 'cancel',
                    id: campaign.id,
                    version: campaign.version,
                  })
                } catch (e) {
                  setError(message(e))
                }
              }}
            >
              Cancel campaign
            </button>
          </div>
        )}
      </section>
      {approved && (
        <section className="card">
          <OutcomeForm
            key={`${campaign.id}-${campaign.version}-${campaign.outcomeVersion}`}
            campaign={campaign}
            busy={busy}
            onSave={(outcome) =>
              command({
                action: 'outcome',
                id: campaign.id,
                version: campaign.version,
                outcome,
              })
            }
          />
        </section>
      )}
    </div>
  )
}
function OutcomeForm({
  campaign,
  busy,
  onSave,
}: {
  campaign: GrowthCampaign
  busy: boolean
  onSave: (outcome: GrowthOutcome) => Promise<void>
}) {
  const old = campaign.outcome,
    today = new Date().toISOString().slice(0, 10)
  const [used, setUsed] = useState(old?.used ?? null),
    [source, setSource] = useState<GrowthOutcome['source']>(
      old?.source ?? 'manual',
    ),
    [start, setStart] = useState(old?.measurementStart || today),
    [end, setEnd] = useState(old?.measurementEnd || today),
    [orders, setOrders] = useState(
      old?.orders == null ? '' : String(old.orders),
    ),
    [revenue, setRevenue] = useState(
      old?.revenueCents == null ? '' : String(old.revenueCents / 100),
    ),
    [spend, setSpend] = useState(
      old?.spendCents == null ? '' : String(old.spendCents / 100),
    ),
    [notes, setNotes] = useState(old?.notes || ''),
    [decisions, setDecisions] = useState<GrowthDecision[]>(
      old?.decisions || [],
    ),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setSaved(false)
    try {
      await onSave({
        used,
        measurementStart: start,
        measurementEnd: end,
        source,
        orders: orders.trim() === '' ? null : Number(orders),
        revenueCents:
          revenue.trim() === '' ? null : Math.round(Number(revenue) * 100),
        spendCents:
          spend.trim() === '' ? null : Math.round(Number(spend) * 100),
        notes: notes.trim(),
        decisions,
      })
      setSaved(true)
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <form onSubmit={submit}>
      <p className="eyebrow">Manual outcome · Approved v{campaign.version}</p>
      <h2 style={{ fontSize: 27 }}>What actually happened?</h2>
      <p>
        No imported analytics. Record what you measured; unknowns stay blank.
        This is historical context, not proof of causation.
      </p>
      {old && (
        <p className="micro">
          Saved: {old.orders ?? 'Unknown'} orders · {money(old.revenueCents)}{' '}
          revenue · {money(old.spendCents)} spend.
        </p>
      )}
      <div className="form-grid">
        <Field label="Campaign use">
          <select
            value={used === null ? 'unknown' : used ? 'yes' : 'no'}
            onChange={(e) =>
              setUsed(
                e.target.value === 'unknown' ? null : e.target.value === 'yes',
              )
            }
          >
            <option value="unknown">Unknown</option>
            <option value="yes">Used</option>
            <option value="no">Unused</option>
          </select>
        </Field>
        <Field label="Measurement source">
          <select
            value={source}
            onChange={(e) => setSource(e.target.value as GrowthOutcome['source'])}
          >
            <option value="manual">Manual observation</option>
            <option value="store">Store records</option>
            <option value="ads">Ad platform</option>
            <option value="analytics">Analytics</option>
          </select>
        </Field>
        <Field label="Measurement start">
          <input
            type="date"
            required
            max={today}
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </Field>
        <Field label="Measurement end">
          <input
            type="date"
            required
            min={start}
            max={today}
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </Field>
        <Field label="Orders">
          <input
            type="number"
            min={0}
            step={1}
            value={orders}
            onChange={(e) => setOrders(e.target.value)}
            placeholder="Unknown"
          />
        </Field>
        <Field label="Revenue ($)">
          <input
            type="number"
            min={0}
            step="0.01"
            value={revenue}
            onChange={(e) => setRevenue(e.target.value)}
            placeholder="Unknown"
          />
        </Field>
        <Field label="Campaign spend ($)">
          <input
            type="number"
            min={0}
            step="0.01"
            value={spend}
            onChange={(e) => setSpend(e.target.value)}
            placeholder="Unknown"
          />
        </Field>
      </div>
      <Field
        label="Notes"
        hint="What did you observe? Avoid customer personal data."
      >
        <textarea
          maxLength={2000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </Field>
      <fieldset style={{ border: 0, padding: 0 }}>
        <legend>Next decisions</legend>
        {(
          [
            ['repeat', 'Repeat the approach'],
            ['reduce_discount', 'Reduce discount'],
            ['increase_discount', 'Explore a higher discount'],
            ['change_channel', 'Change channel'],
            ['pause', 'Pause'],
            ['review_costs', 'Review costs'],
          ] as const
        ).map(([value, label]) => (
          <label className="check-row" key={value}>
            <input
              type="checkbox"
              checked={decisions.includes(value)}
              onChange={(e) =>
                setDecisions(
                  e.target.checked
                    ? [...decisions, value]
                    : decisions.filter((d) => d !== value),
                )
              }
            />
            {label}
          </label>
        ))}
      </fieldset>
      {error && <Notice error>{error}</Notice>}
      {saved && (
        <Notice>Manual outcome saved for this approved version.</Notice>
      )}
      <button className="button secondary" disabled={busy}>
        {busy ? 'Saving…' : 'Save manual outcome'}
      </button>
    </form>
  )
}
