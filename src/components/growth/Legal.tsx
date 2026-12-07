import Link from 'next/link'
export function Legal({ privacy = false }: { privacy?: boolean }) {
  const name = process.env.NEXORA_LEGAL_NAME?.trim(),
    address = process.env.NEXORA_LEGAL_ADDRESS?.trim(),
    email = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim(),
    approved =
      process.env.NEXORA_LEGAL_APPROVED === 'true' && name && address && email
  const sections = privacy
    ? [
        [
          'Data we process',
          'We process account email, password hashes, session and security records, business profiles, confirmed facts, product photos, campaign briefs, copy, static designs, approvals, generation usage, billing references, and outcomes you record. Do not enter customer personal information, payment data, or confidential material you are not authorized to process.',
        ],
        [
          'Offline sample',
          'The free economics sample computes locally in your browser. Its example values are fictional, it does not call an AI provider, and its inputs are not saved to your account.',
        ],
        [
          'Providers and payments',
          'Requested paid campaign generation sends relevant business context and safe structured previous-outcome context to the configured AI provider. Private outcome notes and product image bytes are not sent to the language model. Provider processing and retention policies apply. Product photos are used for local preview/export composition. Stripe handles payment details on hosted pages; we do not store card numbers. Configured email delivery handles verification and recovery links. Hosting, private file storage, and database operations process service records.',
        ],
        [
          'Cookies and browser state',
          'Essential session cookies authenticate your account. Tab storage retains an idempotency key for an unconfirmed campaign request so a network interruption does not silently create duplicate work. This release does not include advertising analytics or automatic ad-platform connections.',
        ],
        [
          'Access, export, and deletion',
          'Use Account to download your records and request permanent account deletion with your password and explicit confirmation. Export before deleting; downloaded copies are your responsibility. Resolve active or uncertain billing and pending checkout before deletion. Removing a photo selection does not delete immutable historical records. Billing, security, legal, and backup records may require separate retention. Contact the operator for retention, correction, or processing-location questions.',
        ],
        [
          'Your choices',
          'Saved work may remain readable after paid access ends. You control campaign approval, download, and manual publication. Providers may process data internationally. The service is intended for adult business users.',
        ],
      ]
    : [
        [
          'Scope of service',
          'Growth Operator helps US business owners check per-order offer economics, maintain business context, create channel copy and static SVG design layouts, review an exact version, export approved work, and record manual outcomes. It does not provide professional financial, legal, or tax advice, guarantee profitability, or automatically publish content.',
        ],
        [
          'Plan and allowance',
          'Growth Operator is $79 USD per month before applicable tax. Each confirmed paid monthly period includes 2 new campaign creation slots and 12 static design slots total, up to 6 designs per campaign request. Revisions consume additional design slots. Failed or interrupted generation retains reserved campaign/design allowance; there are no unlimited retries. Unused allowance expires at period end. No automatic overage is charged. Copy and economics are part of the campaign package; video, AI product photography, ad spend, imported analytics, team seats, and managed human production are excluded.',
        ],
        [
          'Payment and renewal',
          'Checkout is available only when explicitly enabled by the service. An account or checkout return URL does not activate a subscription. The hosted payment page displays the recurring total and applicable tax before you confirm. Confirmed paid subscriptions renew monthly until canceled. Use Manage billing in Account when available to stop renewal; access continues through the confirmed paid period. Cancellation does not automatically issue a refund. Existing subscriptions are not automatically canceled or converted.',
        ],
        [
          'Refunds and service issues',
          'Contact the configured operator for billing mistakes, duplicate charges, or unresolved service failures. Refund eligibility must be confirmed with the operator under the terms disclosed before payment and applicable law; mandatory consumer rights are not waived. Do not purchase while operator identity or final legal review is pending.',
        ],
        [
          'Review and responsibility',
          'You are responsible for permission to use uploaded material, accuracy of confirmed facts, claims, prices, and suitability for each channel. Review every word and design before approving the exact version. A changed profile or revision invalidates prior approval and requires a fresh approved package. Economics reflect your assumptions, not guaranteed performance. Manual outcomes are not automatic analytics or proof of attribution.',
        ],
        [
          'Exports and access',
          'Approved unchanged packages can be downloaded as self-contained HTML containing SVG designs, copy, economics, and campaign data. You publish manually. Saved work remains readable without active paid access, subject to account retention and security restrictions. Account JSON exports and historical files are available separately in Account.',
        ],
        [
          'Account and changes',
          'Protect your credentials and do not misuse the service. Material future plan changes must be disclosed before applying to a renewal. Account deletion is permanent, is separate from subscription cancellation, and may require billing reconciliation first. Billing, legal, and security records may need separate retention.',
        ],
      ]
  return (
    <div className="page narrow legal">
      <p className="eyebrow">NEXORA · Growth Operator</p>
      <h1 style={{ fontSize: 42 }}>
        {privacy ? 'Privacy notice' : 'Terms & billing scope'}
      </h1>
      {!approved && (
        <div className="notice" role="status">
          Prelaunch policy draft. Legal operator details or final review are
          pending. Do not purchase under an unapproved draft.
        </div>
      )}
      <section className="card">
        <strong>{name || 'Legal operator pending'}</strong>
        <p>{address || 'Business address pending'}</p>
        {email ? (
          <a href={`mailto:${email}`}>{email}</a>
        ) : (
          <p>Support contact pending configuration.</p>
        )}
      </section>
      {sections.map(([title, text]) => (
        <section key={title}>
          <h2>{title}</h2>
          <p>{text}</p>
        </section>
      ))}
      <div className="actions">
        <Link href="/account">Account & data controls</Link>
        <Link href="/pricing">Pricing</Link>
        <Link href={privacy ? '/terms' : '/privacy'}>
          {privacy ? 'Terms' : 'Privacy'}
        </Link>
      </div>
    </div>
  )
}
