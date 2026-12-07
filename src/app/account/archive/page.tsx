import Link from 'next/link'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { currentUser } from '@/lib/server/auth'
import { legacyArchive } from '@/lib/server/legacy-obligations'
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const metadata = {
  title: 'Historical archive',
  robots: { index: false, follow: false },
}
export default async function ArchivePage() {
  const incoming = await headers()
  const user = currentUser(
    new Request('http://archive.internal/', {
      headers: { cookie: incoming.get('cookie') || '' },
    }),
  )
  if (!user) redirect('/login?next=%2Faccount%2Farchive')
  const archive = legacyArchive(user.id)
  return (
    <div className="page stack">
      <header className="page-title">
        <div>
          <p className="eyebrow">Read-only historical archive</p>
          <h1>Your earlier work.</h1>
          <p>
            Original saved versions, files, and activity. Available without a
            new subscription.
          </p>
        </div>
        <Link href="/account">Back to account</Link>
      </header>
      <section className="card">
        <p>{archive.note}</p>
        <p>
          No legacy workflow is restarted here. The original amounts,
          currencies, dates and time zones below have not been converted to the
          new plan.
        </p>
        {archive.unresolvedObligations && (
          <div role="status">
            <h2>Historical rights need review</h2>
            <p>
              There are outstanding or ambiguous legacy records. New checkout or
              account deletion may be blocked until support reviews actual
              delivery, payments, and your agreed resolution. This page does not
              refund, fulfill, cancel or change your billing.
            </p>
            <ul>
              {archive.reviewReasons.map((reason) => (
                <li key={reason}>
                  {reason.replaceAll('_', ' ').toLowerCase()}
                </li>
              ))}
            </ul>
            <Link href="/account#billing">
              Manage existing billing or contact support
            </Link>
          </div>
        )}
        {archive.unavailableRecords > 0 && (
          <p role="status">
            {archive.unavailableRecords} saved item(s) could not be safely
            displayed. They remain stored; contact support for a restricted
            review.
          </p>
        )}
        <p>
          <a
            href="/api/account/archive"
            target="_blank"
            rel="noopener noreferrer"
          >
            Open safe archive JSON
          </a>
          . Download media separately before deleting your account; JSON is not
          a file backup.
        </p>
      </section>
      <section className="card">
        <h2>Saved text versions</h2>
        {!archive.assets.length && <p>No readable historical text assets.</p>}
        {archive.assets.map((asset) => (
          <article key={asset.id} style={{ marginBlock: 24 }}>
            <h3>
              {asset.kind} · {asset.language} · {asset.channel}
            </h3>
            {asset.versions.map((version) => {
              const url = `/api/account/archive/assets/${encodeURIComponent(asset.id)}?version=${version.version}`
              return (
                <details key={version.version}>
                  <summary>
                    Version {version.version} · {version.title} ·{' '}
                    {version.reviewStatus}
                  </summary>
                  <p>
                    Saved: {version.createdAt}; approved:{' '}
                    {version.approvedAt || 'not approved'}.
                  </p>
                  <pre
                    style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
                  >
                    {version.body}
                  </pre>
                  {version.reviewStatus === 'approved' && version.approvedAt ? (
                    <p>
                      <a href={url} target="_blank" rel="noopener noreferrer">
                        Open exact approved plain text
                      </a>{' '}
                      · <a href={`${url}&download=1`}>Download .txt</a>
                    </p>
                  ) : (
                    <p>
                      Historical draft only. No editing or new approval in this
                      archive.
                    </p>
                  )}
                </details>
              )
            })}
          </article>
        ))}
      </section>
      <section className="card">
        <h2>Original private media</h2>
        {!archive.files.length && <p>No readable media records.</p>}
        <ul>
          {archive.files.map((file) => (
            <li key={file.id}>
              {file.name} · {file.role} · {file.bytes} bytes —{' '}
              <a href={file.download} target="_blank" rel="noopener noreferrer">
                Open original
              </a>{' '}
              · <a href={`${file.download}?download=1`}>Download original</a>
            </li>
          ))}
        </ul>
        <p>
          These links read existing private files with your session. Missing or
          damaged files are not recreated; contact support if a saved original
          is unavailable.
        </p>
      </section>
      <section className="card">
        <h2>Historical media jobs</h2>
        {!archive.mediaJobs.length && <p>No historical media jobs.</p>}
        <ul>
          {archive.mediaJobs.map((job) => (
            <li key={job.id}>
              {job.createdAt} · design version {job.version} · {job.status}
              {job.outputFileId && (
                <>
                  {' '}
                  ·{' '}
                  <a
                    href={`/api/account/archive/media/${encodeURIComponent(job.outputFileId)}`}
                  >
                    Open saved output
                  </a>
                </>
              )}
              {['queued', 'running'].includes(job.status) &&
                ' — awaiting operator review; no worker is started by this page.'}
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <h2>Original history and entitlement records</h2>
        <p>
          Includes retired weekly plans and diagnostics, approvals/design
          versions, manual results, reservations, and historical
          subscription/top-up summaries. These are stored observations, not
          confirmation of current provider billing or fulfillment. Sensitive
          service fields are excluded.
        </p>
        {!archive.records.length && <p>No historical records.</p>}
        {archive.records.map((record) => (
          <details key={`${record.kind}:${record.id}`}>
            <summary>
              {record.kind} · {record.recordedAt}
            </summary>
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
              {JSON.stringify(record.data, null, 2)}
            </pre>
          </details>
        ))}
      </section>
    </div>
  )
}
