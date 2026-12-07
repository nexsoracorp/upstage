# Growth Operator — deployment gate and rollback

**Default: preview only.** Completing a local build, having an API key or setting an attestation flag is not evidence of release readiness. GitHub approval, deployment approval and taking real payments are three separate decisions. No deployment, remote migration, charge or subscription conversion is part of this refactor.

## 1. Preserve existing customers before changing the executable

1. Inventory the current application SHA, private database **and** media volume paths, webhook destination/version, backup system and seller account. Do not print credentials. Verify the database is actually the one the current instance uses. Do not select a fresh/empty volume in lieu of a migration.
2. Run `npm run ops:legacy-inventory -- --database /absolute/private/copy.sqlite` on a fresh consistent copy. Review previously sold text/creative subscriptions, prepaid scenes/video, finished files and queued exports. Cross-check Stripe and outstanding financial/customer support obligations; local records alone cannot prove there are none. Do not open new checkout or retire the old worker if there are unfulfilled obligations. Fulfil on an isolated, supported old deployment, or obtain the owner's consent to an appropriate migration/refund with actual provider evidence. Never silently auto-cancel or reprice. Existing browser-local-only data stays in the old browser; do not silently upload it or clear local storage. Give a read-only export window from the previous release if needed.
3. Back up; test restoration as below. Exercise read-only old assets, original media, login and portal availability on a **copy**. The new single-product runtime intentionally does not run the old creative queue.

## 2. Backup, restore, erase

```sh
npm run ops:backup -- --database /absolute/private/live.sqlite --media /absolute/private/media --destination /private/backups/new-snapshot
npm run ops:verify-backup -- --backup /private/backups/new-snapshot --restore-to /private/restore/new-drill
```

The paths above are placeholders and the destination must not exist. Use a private, encrypted volume, least-privilege operator access, off-host encrypted copies and a tested retention period; repository code does not supply a hosted KMS, restore service or automatic backup scheduler. WAL snapshots include committed work, media are verified against stored digests, and restore never overwrites live files. For final cutover, freeze writes and the old worker; verify the manifest, counts, representative users, media, old rights and approval versions on an isolated restore before reopening. Stop if anything differs. An encrypted backup made before erasure can still contain the customer's old data: keep a restricted erasure/suppression register separate from backups; reapply erasures and revoke sessions before any restoration goes live. Do not upload an operational backup or pilot file into this public repository.

Self-service erasure requires reauthentication and resolves outstanding billing first. Sessions/tokens are revoked; media filenames queued for unlink are removed or retried with `npm run ops:cleanup-media` against the correct persistent database/media path. Backups and payment processor records have separate retention/deletion requirements; the application cannot erase a processor's legally required records. Assign a responsible operator for unresolved requests and retention.

## 3. Model, payment, support and quality gates

* Set the server-side explicit provider/model. Validate with a consented, non-sensitive offer using the deployment's actual endpoint; check the provider data-use/retention contract. For a fallback, explicitly switch config and rerun the same fixed cases. Do not replay a timed-out call automatically. Compare token estimates with bills, including unknown/failed attempts; cost estimates are never posted as actual invoices.
* Review the strategy's per-campaign KRW 5,000 target/paid account KRW 10,000 monthly AI budget against contract rates. The campaign reservation is conservative; failures and regenerated designs use allowance, with no overage checkout. Explain this in the pilot, and review failed-reservation relief manually; do not use database edits to simulate payments.
* Choose a payment processor that actually approves the registered seller. Stripe is reused **conditionally**, not proof a Korean seller can sell through it. Paddle/MoR is not implemented. Create a new US$79 USD monthly recurring price, configure the cancellation portal, signed webhooks, seller details, tax/refund terms, tested English support and a verified email sender. Do not reuse prior `Growth`/creative prices or trial subscriptions. Staging fixture tests do not approve a live price or constitute payment.
* In a controlled, separately authorized merchant test, document actual payment settlement, return without webhook, event replay/order, cancel-at-period-end, expiry, refund/reversal and entitlement loss. Save proof in a private system; put only a nonsecret reference in `GROWTH_LIVE_PROOF_REFERENCE`. If this cannot be done, **do not sell**. Confirm transport/TLS, database and media encryption, recovery responsibility and bill monitoring. `npm run launch:preflight` only checks configuration; it is not a certification.
* Validate signup/reset/logout, account isolation, edit + reapproval, price changes, missing margins, file specs, stale versions, expired periods, and unknown provider outcomes with consented test accounts. Severe factual, approval, billing or separation errors mean **Stop: restricted sample only**. Lock new checkout and generation; keep read/export/support and webhook reconciliation available for existing owners.

## 4. Supabase is not the live repository

There is one authoritative write path: local SQLite on a persistent single-instance deployment. Do not use ephemeral disks or multiple independent replicas. The existing separate PostgreSQL schema and private bucket utilities are retained for controlled evaluation. `SUPABASE_URL`/database credentials do **not** switch the application's request path. No real project or bucket was checked as part of this work.

Migration commands require explicit `NEXORA_MIGRATION_CONFIRMED=true`, a **new staging target**, verified TLS (supply a trusted CA file where needed), and a verified snapshot. The SQLite import refuses a nonempty target and unresolved old media jobs/deletion queues rather than updating an existing account. The SQL copy does not transfer binary media to a bucket or the full old worker runtime; do not treat it as a backup, live cutover, or cross-database parity proof. Keep both local snapshot and private media until async auth/billing/growth/media repositories, permissions, recovery and parity are proven on that target. Bucket reads must remain private and owner-authorized.

## 5. Rollback / pilot decision

Before reopening writes, rollback is the recorded previous executable plus the matching untouched pre-switch snapshot and media; stop all writers first. After any new writes or provider events, do **not** replace the DB with an older copy: freeze writes, preserve the current snapshot, reconcile payment webhooks, erasures, generation reservations and new outcomes on an isolated copy, then select a compatible version. Turn off new sales in either product until reconciled.

The pilot targets are not release claims: the 12/08 report requires at least five real customers, P0 safety/billing/quality, actual use and early repeat demand before limited expansion. Measure matched user labor time, use per tracked output, mature 30-day paid cohorts, due first renewals, all-in cost and refunds. Refer to `PILOT_EVIDENCE.md`. No bulk outreach, social posting, or customer analytics collection is performed by this app.
