'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { GrowthWorkspace } from '@/lib/growth/service'
import { Field, Notice, download, message, request, useSession } from './shared'
export function Account() {
  const router = useRouter()
  const session = useSession(),
    [workspace, setWorkspace] = useState<GrowthWorkspace | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [password, setPassword] = useState(''),
    [confirm, setConfirm] = useState(''),
    [offered, setOffered] = useState(false),
    [understood, setUnderstood] = useState(false)
  const lock = useRef(false)
  const load = useCallback(async () => {
    try {
      setWorkspace(await request<GrowthWorkspace>('/api/growth'))
    } catch (e) {
      setError(message(e))
    }
  }, [])
  useEffect(() => {
    if (session.user) {
      const frame = requestAnimationFrame(() => {
        void load()
      })
      return () => cancelAnimationFrame(frame)
    }
  }, [session.user, load])
  async function action(fn: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      await fn()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
      lock.current = false
    }
  }
  async function billingRedirect(path: string) {
    await action(async () => {
      const data = await request<{ url: string }>(path, {})
      const url = new URL(data.url, window.location.origin)
      if (url.protocol !== 'https:')
        throw new Error(
          'Billing returned an invalid link. Please contact support.',
        )
      window.location.assign(url.toString())
    })
  }
  async function deleteAccount(e: FormEvent) {
    e.preventDefault()
    if (!offered || !understood || confirm !== 'DELETE') return
    await action(async () => {
      await request('/api/account/delete', { password, confirm: 'DELETE' })
      router.replace('/?account=deleted')
      router.refresh()
    })
  }
  if (session.loading)
    return (
      <div className="page" role="status">
        Opening account access…
      </div>
    )
  if (session.error)
    return (
      <div className="page narrow">
        <Notice error>{session.error}</Notice>
        <button
          className="button secondary"
          onClick={() => window.location.reload()}
        >
          Reload account access
        </button>
      </div>
    )
  if (!session.user)
    return (
      <div className="page narrow">
        <p className="eyebrow">Account access</p>
        <h1 style={{ fontSize: 42 }}>Your account, your control.</h1>
        <p>
          Log in to manage billing, export your data, or delete your account.
        </p>
        <div className="actions">
          <Link className="button" href="/login">
            Log in
          </Link>
          <Link className="button secondary" href="/register">
            Create account
          </Link>
          <Link href="/forgot-password">Reset password</Link>
        </div>
      </div>
    )
  const billing = workspace?.billing
  return (
    <div className="page">
      <div className="page-title">
        <div>
          <p className="eyebrow">Account & access</p>
          <h1>You’re in control.</h1>
          <p>{session.user.email}</p>
        </div>
        <button
          className="button secondary small"
          disabled={busy}
          onClick={() =>
            void action(async () => {
              await request('/api/auth/logout', {})
              router.replace('/login')
              router.refresh()
            })
          }
        >
          Log out
        </button>
      </div>
      {error && <Notice error>{error}</Notice>}
      {success && <Notice>{success}</Notice>}
      <div className="two-grid">
        <div className="stack">
          <section className="card" id="billing">
            <p className="eyebrow">One focused plan</p>
            <h2>Growth Operator</h2>
            <p className="price">
              $79<span> / month</span>
            </p>
            <p>
              USD before applicable tax. 2 campaigns and 12 static SVG designs
              per paid monthly period; up to 6 designs per campaign request.
            </p>
            <ul className="list">
              <li>Business profile and deterministic offer economics</li>
              <li>Campaign brief, channel copy, static design review</li>
              <li>Exact-version approval and offline package download</li>
              <li>Manual outcome recording and next decisions</li>
            </ul>
            <Notice>
              {!billing
                ? 'Checking server availability…'
                : billing.active
                  ? 'The server confirms an active paid period.'
                  : billing.reconciliationRequired
                    ? 'Billing needs reconciliation. Refresh billing before making changes.'
                    : billing.checkoutAvailable
                      ? 'Checkout is available. Review the final recurring total on the hosted payment page before subscribing.'
                      : 'Checkout is not open. You have not been subscribed or charged by visiting this page.'}
            </Notice>
            {billing?.active && (
              <p className="micro">
                Paid access through{' '}
                {new Date(billing.periodEnd).toLocaleDateString('en-US')}.{' '}
                {billing.cancelAtPeriodEnd
                  ? 'Renewal is canceled; access continues until period end.'
                  : 'Renews monthly until canceled.'}
              </p>
            )}
            <div className="actions">
              <button
                className="button"
                disabled={
                  busy ||
                  !billing?.checkoutAvailable ||
                  billing.active ||
                  billing.reconciliationRequired
                }
                onClick={() => void billingRedirect('/api/billing/checkout')}
              >
                Continue to $79/mo checkout
              </button>
              <button
                className="button secondary"
                disabled={busy || !billing?.portalAvailable}
                onClick={() => void billingRedirect('/api/billing/portal')}
              >
                Manage billing
              </button>
              <button
                className="text-button"
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    await request('/api/billing/refresh', {})
                    await load()
                    setSuccess(
                      'Billing checked with the server. Access is shown only when the paid period is confirmed.',
                    )
                  })
                }
              >
                Refresh billing
              </button>
            </div>
            <p className="micro">
              Revisions consume design slots; failed/interrupted attempts retain
              quota reservations. Unused allowance does not roll over. No
              automatic overage. Saved work remains readable without active paid
              access. Existing plans are not automatically converted.
            </p>
            <Link href="/terms">Read billing terms & scope</Link>
          </section>
          <section className="card">
            <h2 style={{ fontSize: 27 }}>Account security</h2>
            <p>
              Verify ownership before checkout when required. Account email
              depends on the configured email service.
            </p>
            <div className="actions">
              <button
                className="button secondary"
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    const data = await request<{ message: string }>(
                      '/api/account/email',
                      { purpose: 'verify' },
                    )
                    setSuccess(data.message)
                  })
                }
              >
                Send verification email
              </button>
              <Link href="/forgot-password">Reset password</Link>
            </div>
            <p className="micro">
              Check your inbox and spam folder. A sent request does not mean
              verification is complete.
            </p>
          </section>
        </div>
        <div className="stack">
          <section className="card">
            <p className="eyebrow">Your data</p>
            <h2 style={{ fontSize: 27 }}>Take a copy with you.</h2>
            <p>
              Download your account records as JSON. Approved campaign design
              packages are downloaded separately from the workspace.
            </p>
            <button
              className="button secondary"
              disabled={busy}
              onClick={() =>
                void action(async () => {
                  await download('/api/account/data', 'nexora-account.json')
                  setSuccess(
                    'Account export download started. Keep the file somewhere private.',
                  )
                })
              }
            >
              Download account data
            </button>
            <p style={{ marginTop: 15 }}>
              <Link href="/account/archive">Historical assets and files</Link>
            </p>
            <p className="micro" style={{ marginTop: 15 }}>
              Exports may contain business details and private notes. Keep
              downloaded files secure.
            </p>
          </section>
          <section className="card">
            <p className="eyebrow">Permanent account deletion</p>
            <h2 style={{ fontSize: 27 }}>Before you go.</h2>
            <p>
              Export your data first. Deletion is permanent and signs out your
              sessions. It does not cancel a subscription; resolve active
              billing and pending checkout first.
            </p>
            {!offered ? (
              <button
                className="button secondary"
                onClick={() => setOffered(true)}
              >
                Review export & deletion options
              </button>
            ) : (
              <>
                <Notice>Would you like an export before deletion?</Notice>
                <div className="actions">
                  <button
                    className="button secondary small"
                    disabled={busy}
                    onClick={() =>
                      void action(async () => {
                        await download(
                          '/api/account/data',
                          'nexora-account.json',
                        )
                        setSuccess(
                          'Export download started. Confirm it is saved before deleting.',
                        )
                      })
                    }
                  >
                    Download first
                  </button>
                </div>
                <form onSubmit={deleteAccount}>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      required
                      checked={understood}
                      onChange={(e) => setUnderstood(e.target.checked)}
                    />
                    I have saved the data I need, or deliberately choose to
                    continue without an export. I understand deletion is
                    permanent.
                  </label>
                  <Field label="Current password">
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      maxLength={128}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </Field>
                  <Field label="Type DELETE to confirm">
                    <input
                      required
                      autoComplete="off"
                      pattern="DELETE"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                    />
                  </Field>
                  <button
                    className="button danger"
                    disabled={
                      busy || !understood || confirm !== 'DELETE' || !password
                    }
                  >
                    {busy ? 'Please wait…' : 'Permanently delete account'}
                  </button>
                </form>
              </>
            )}
            <p className="micro" style={{ marginTop: 18 }}>
              Billing, legal, security, and backup records may require separate
              retention. Review the <Link href="/privacy">privacy notice</Link>.
            </p>
          </section>
        </div>
      </div>
    </div>
  )
}
