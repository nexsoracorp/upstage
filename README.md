# NEXORA Growth Operator

An English-first pilot for a business that already sells an offer. Save a confirmed product profile, compare promotion economics, prepare channel-specific copy and static creative, review an exact version, download a private package, and record what was actually used. Downloads are **not** publication, revenue, or evidence of improved sales.

**Status: local implementation / limited preview; public paid launch is not approved by this repository.** Growth is the proposed **US$79/month, two campaigns, twelve static designs total, up to six per campaign**. There is no Pro checkout, ad buying, automatic publishing, long video, voice agent, or generalized computer agent. Preview is a deterministic, labeled example, not a simulated subscriber. Text-model choices are grounded in owner-confirmed facts; photos and graphics are rendered locally. The owner must still check claims, dates, and image rights.

## Run locally

Use Node **24.14 or later in the 24.x line** and npm. No provider keys, payment account or external DB are required for the sample, local accounts, profile editing, data export or local checks.

```sh
npm ci
npm run dev
# Open http://localhost:3000 and choose the sample, or register a local test account.
npm run check        # lint, TypeScript, offline tests, production build and registry audit
npm run smoke        # after building; ephemeral loopback server + newly created temporary DB
npm run pilot:evidence -- --file docs/pilot-template.json --as-of 2026-12-08
npm run launch:preflight   # EXPECTED to block with default settings; no network or charges
```

Start with `.env.example` only when needed. Never commit `.env`, API credentials, a customer SQLite file, media, unredacted pilot observations or private billing evidence. `APP_ORIGIN` must be the actual origin of the client. Real generation needs the operator's server-side model credentials, a pinned model, approved rates and budgets, **and** an independently verified paid period. A redirect, browser state, or purchase intent cannot grant it. Do not enable launch flags simply to try a demo.

## Read the code

| Area | Location | What is enforced |
|---|---|---|
| Business facts / economics | `src/lib/growth/` | Integer USD cents, null for missing costs, explicit channels and allowances, versioned offer snapshots. |
| Campaign execution | `src/lib/growth/service.ts`, `src/app/api/growth/` | Owner-scoped requests, idempotent reservations, finite attempts, validation, exact-version approval and hash-checked export. |
| Provider / images | `src/lib/server/provider.ts`, `src/lib/growth/photo.ts` | Structured choices only, bounded HTTP, real provider or explicit error (no fake success), private photo lookup and static rendering. |
| Subscription | `src/lib/server/billing.ts`, `src/app/api/billing/` | Conditional Stripe adapter, isolated Growth price, provider reconciliation and paid evidence. No legacy plan conversion. |
| Account / recovery | `src/lib/server/`, `scripts/*backup*.mjs` | Existing SQLite users/sessions, account reset/verification, owner-only data export, erasure guard, private media and verified isolated restore. |
| Customer validation | [Pilot evidence guide](docs/PILOT_EVIDENCE.md) | Manually linked, pseudonymous evidence. No data is a missing observation, not a 0% rate or a commercial success. |

The independent web and browser UI live in `src/app` and `src/components/growth`. The offline HTML package is **internal**, containing costs and facts. Publish only individual approved channel files and creative, manually. The runtime records token telemetry and **estimated** costs, not provider invoices. No automatic fallback/replay following an ambiguous provider response.

## Before switching any existing deployment

[Release and migration runbook](docs/RELEASE_RUNBOOK.md). Single instance + persistent private SQLite/media volume is the supported runtime. Supabase migration utilities and schema are **staging foundations**, not a production adapter. Legacy records are not converted into new facts, subscriptions or dollar-denominated outcomes. Product histories, useful generated reports and dated working documents remain available in `reports/`, `reviews/` and `docs/archive/2026-11/`; they describe the old product, not current prices or release status.
