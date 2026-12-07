#!/usr/bin/env node
/** Offline, manually supplied pilot evidence. No network, database or CRM integration. */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const DAY = 86400000
const COMPONENTS = ['api', 'software', 'support', 'other']
const has = (o, k) => Object.hasOwn(o, k)
const fail = (message) => {
  throw new Error(message)
}
const id = (v, p) => {
  if (typeof v !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(v))
    fail(`${p}: opaque ID required (1–64 ASCII letters/digits/_/-)`)
}
const nullableId = (v, p) => {
  if (v !== null) id(v, p)
}
const number = (v, p, nullable = true) => {
  if (nullable && v === null) return
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1e12)
    fail(`${p}: finite nonnegative number <= 1e12 required`)
}
export function date(value, path = 'date', nullable = false) {
  if (nullable && value === null) return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    fail(`${path}: YYYY-MM-DD required`)
  const stamp = Date.parse(`${value}T00:00:00.000Z`)
  if (
    !Number.isFinite(stamp) ||
    new Date(stamp).toISOString().slice(0, 10) !== value ||
    value < '1900-01-01'
  )
    fail(`${path}: invalid calendar date`)
  return stamp
}
const shape = (v, keys, p) => {
  if (!v || typeof v !== 'object' || Array.isArray(v))
    fail(`${p}: object required`)
  for (const k of keys)
    if (!has(v, k))
      fail(`${p}.${k}: missing field; use null for missing observation`)
  for (const k of Object.keys(v))
    if (!keys.includes(k))
      fail(`${p}.${k}: unsupported field (do not include personal information)`)
}
const choice = (v, values, p) => {
  if (!values.includes(v))
    fail(`${p}: expected ${values.map(String).join('/')}`)
}
const onOrBefore = (v, asOf, p) => {
  if (v !== null && date(v, p) > asOf)
    fail(`${p}: future observation after as-of`)
}
const ratio = (numerator, denominator) => ({
  numerator,
  denominator,
  ratio: denominator === 0 ? null : numerator / denominator,
})
const sum = (values) => values.reduce((a, b) => a + b, 0)
export function emptyTemplate() {
  return {
    schemaVersion: 2,
    currency: 'KRW',
    participants: [],
    attempts: [],
    commercialEvents: [],
    costs: [],
  }
}

export function validate(input, asOfDate) {
  const asOf = date(asOfDate, 'asOf')
  shape(
    input,
    [
      'schemaVersion',
      'currency',
      'participants',
      'attempts',
      'commercialEvents',
      'costs',
    ],
    'input',
  )
  if (input.schemaVersion !== 2)
    fail(
      'schemaVersion: only 2 is supported; manually migrate attempt outputUsed to individually inventoried outputs',
    )
  if (typeof input.currency !== 'string' || !/^[A-Z]{3}$/.test(input.currency))
    fail('currency: one 3-letter currency required; no FX conversion')
  const maps = {}
  for (const collection of [
    'participants',
    'attempts',
    'commercialEvents',
    'costs',
  ]) {
    if (!Array.isArray(input[collection])) fail(`${collection}: array required`)
    if (input[collection].length > 10000)
      fail(`${collection}: pilot limit is 10000 rows`)
    maps[collection] = new Map()
    input[collection].forEach((row, i) => {
      if (!row || typeof row !== 'object')
        fail(`${collection}[${i}]: object required`)
      id(row.id, `${collection}[${i}].id`)
      if (maps[collection].has(row.id))
        fail(`${collection}: duplicate ID ${row.id}`)
      maps[collection].set(row.id, row)
    })
  }
  const ref = (v, collection, p) => {
    id(v, p)
    if (!maps[collection].has(v)) fail(`${p}: unknown ${collection} ID ${v}`)
  }
  for (const p of input.participants) {
    shape(
      p,
      ['id', 'firstCampaign', 'repeat30', 'renewal'],
      `participant ${p.id}`,
    )
    shape(
      p.firstCampaign,
      ['completedDate', 'evidenceId'],
      `participant ${p.id}.firstCampaign`,
    )
    date(p.firstCampaign.completedDate, 'firstCampaign.completedDate', true)
    onOrBefore(
      p.firstCampaign.completedDate,
      asOf,
      'firstCampaign.completedDate',
    )
    nullableId(p.firstCampaign.evidenceId, 'firstCampaign.evidenceId')
    if (
      (p.firstCampaign.completedDate === null) !==
      (p.firstCampaign.evidenceId === null)
    )
      fail(
        'firstCampaign: completion date and evidence ID must be supplied together',
      )
    shape(
      p.repeat30,
      ['status', 'date', 'evidenceId'],
      `participant ${p.id}.repeat30`,
    )
    choice(p.repeat30.status, ['yes', 'no', 'unknown', null], 'repeat30.status')
    date(p.repeat30.date, 'repeat30.date', true)
    nullableId(p.repeat30.evidenceId, 'repeat30.evidenceId')
    onOrBefore(p.repeat30.date, asOf, 'repeat30.date')
    if (['yes', 'no'].includes(p.repeat30.status)) {
      if (p.repeat30.date === null || p.repeat30.evidenceId === null)
        fail('repeat30: yes/no requires observation date and local evidence ID')
    } else if (p.repeat30.date !== null || p.repeat30.evidenceId !== null)
      fail('repeat30: unknown/missing must have null date/evidenceId')
    shape(
      p.renewal,
      ['dueDate', 'status', 'date', 'paymentId'],
      `participant ${p.id}.renewal`,
    )
    date(p.renewal.dueDate, 'renewal.dueDate', true)
    date(p.renewal.date, 'renewal.date', true)
    onOrBefore(p.renewal.date, asOf, 'renewal.date')
    nullableId(p.renewal.paymentId, 'renewal.paymentId')
    choice(
      p.renewal.status,
      ['paid', 'not_paid', 'unknown', null],
      'renewal.status',
    )
    if (p.renewal.status === 'paid') {
      if (
        p.renewal.date === null ||
        p.renewal.paymentId === null ||
        p.renewal.dueDate === null
      )
        fail('renewal: paid requires dueDate/date/paymentId')
      ref(p.renewal.paymentId, 'commercialEvents', 'renewal.paymentId')
    } else if (p.renewal.status === 'not_paid') {
      if (
        p.renewal.date === null ||
        p.renewal.dueDate === null ||
        p.renewal.paymentId !== null
      )
        fail('renewal: not_paid requires dueDate/date and null paymentId')
      if (p.renewal.date < p.renewal.dueDate)
        fail('renewal: not_paid observation cannot precede dueDate')
    } else if (p.renewal.date !== null || p.renewal.paymentId !== null)
      fail('renewal: unknown/missing must have null date/paymentId')
  }
  for (const a of input.attempts) {
    shape(
      a,
      [
        'id',
        'participantId',
        'date',
        'phase',
        'status',
        'quality',
        'matched',
        'outputs',
        'comparisonId',
        'baseline',
        'service',
      ],
      `attempt ${a.id}`,
    )
    ref(a.participantId, 'participants', 'attempt.participantId')
    date(a.date, 'attempt.date')
    onOrBefore(a.date, asOf, 'attempt.date')
    choice(a.phase, ['first', 'repeat'], 'attempt.phase')
    choice(a.status, ['completed', 'failed', 'pending'], 'attempt.status')
    choice(a.quality, ['valid', 'invalid', 'unknown', null], 'attempt.quality')
    choice(a.matched, [true, false, null], 'attempt.matched')
    if (a.outputs !== null) {
      if (!Array.isArray(a.outputs) || a.outputs.length > 10000)
        fail(
          'attempt.outputs: array of at most 10000 actual assets or null required',
        )
      for (const o of a.outputs) {
        shape(o, ['id', 'kind', 'used'], 'output')
        id(o.id, 'output.id')
        choice(
          o.kind,
          ['email', 'social', 'ad', 'image', 'other'],
          'output.kind',
        )
        choice(o.used, [true, false, 'unknown', null], 'output.used')
      }
    }
    nullableId(a.comparisonId, 'attempt.comparisonId')
    if (a.matched === true && a.comparisonId === null)
      fail('attempt: matched comparison requires comparisonId')
    for (const side of ['baseline', 'service']) {
      shape(
        a[side],
        ['setupMinutes', 'touchMinutes', 'waitMinutes'],
        `attempt.${side}`,
      )
      for (const k of ['setupMinutes', 'touchMinutes', 'waitMinutes'])
        number(a[side][k], `attempt.${side}.${k}`)
    }
  }
  const outputIds = new Set()
  for (const a of input.attempts)
    for (const o of a.outputs ?? []) {
      if (outputIds.has(o.id))
        fail(`duplicate output ID ${o.id}: an asset cannot be counted twice`)
      outputIds.add(o.id)
      if (outputIds.size > 10000)
        fail('outputs: pilot limit is 10000 actual assets')
    }
  const comparisons = new Set()
  for (const a of input.attempts) {
    if (a.comparisonId !== null) {
      if (comparisons.has(a.comparisonId))
        fail(
          `duplicate comparisonId ${a.comparisonId}: baseline cannot be counted twice`,
        )
      comparisons.add(a.comparisonId)
    }
  }
  for (const e of input.commercialEvents) {
    shape(
      e,
      ['id', 'participantId', 'date', 'kind', 'amount', 'evidenceId'],
      `commercialEvent ${e.id}`,
    )
    ref(e.participantId, 'participants', 'commercialEvent.participantId')
    date(e.date, 'commercialEvent.date')
    onOrBefore(e.date, asOf, 'commercialEvent.date')
    choice(e.kind, ['quote', 'intent', 'paid'], 'commercialEvent.kind')
    number(e.amount, 'commercialEvent.amount')
    nullableId(e.evidenceId, 'commercialEvent.evidenceId')
    if (
      e.kind === 'paid' &&
      (e.amount === null || e.amount <= 0 || e.evidenceId === null)
    )
      fail(
        'paid: positive amount and manually checked payment evidence ID required',
      )
  }
  const paidEvidence = new Set()
  for (const e of input.commercialEvents.filter((e) => e.kind === 'paid')) {
    if (paidEvidence.has(e.evidenceId))
      fail('paid: duplicate payment evidence ID')
    paidEvidence.add(e.evidenceId)
  }
  for (const p of input.participants) {
    const payments = input.commercialEvents
      .filter((e) => e.participantId === p.id && e.kind === 'paid')
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    const start = payments[0]
    if (
      !start &&
      (['yes', 'no'].includes(p.repeat30.status) ||
        ['paid', 'not_paid'].includes(p.renewal.status))
    )
      fail('cohort outcome requires a verified paid start')
    if (
      ['yes', 'no'].includes(p.repeat30.status) &&
      p.firstCampaign.completedDate === null
    )
      fail('repeat30: first completed campaign and evidence required')
    const end =
      p.firstCampaign.completedDate === null
        ? null
        : date(p.firstCampaign.completedDate) + 30 * DAY
    if (
      p.repeat30.status === 'yes' &&
      !(
        date(p.repeat30.date) >= date(p.firstCampaign.completedDate) &&
        date(p.repeat30.date) <= end
      )
    )
      fail(
        'repeat30 yes: second campaign START must be within days 0–30 after first completed campaign',
      )
    if (p.repeat30.status === 'no' && date(p.repeat30.date) < end)
      fail('repeat30 no requires completed 30-day observation window')
    if (!start && p.renewal.dueDate !== null)
      fail('renewal dueDate requires a verified paid start')
    if (!start) continue
    if (p.renewal.dueDate !== null && p.renewal.dueDate <= start.date)
      fail('renewal dueDate must follow first payment')
    if (p.renewal.status === 'paid') {
      const e = maps.commercialEvents.get(p.renewal.paymentId)
      if (
        e.kind !== 'paid' ||
        e.participantId !== p.id ||
        e.date !== p.renewal.date ||
        e.id === start.id ||
        e.date <= start.date
      )
        fail(
          'renewal payment must be a separate later verified payment for same participant/date',
        )
    }
  }
  const covered = new Set()
  for (const c of input.costs) {
    shape(c, ['id', 'attemptId', ...COMPONENTS], `cost ${c.id}`)
    ref(c.attemptId, 'attempts', 'cost.attemptId')
    if (covered.has(c.attemptId))
      fail('cost: one aggregate cost row per attempt required')
    covered.add(c.attemptId)
    for (const k of COMPONENTS) number(c[k], `cost.${k}`)
  }
  return input
}

export function summarize(input, asOfDate) {
  validate(input, asOfDate)
  const asOf = date(asOfDate)
  const { participants, attempts, commercialEvents, costs } = input
  const exclusion = (a) => {
    if (a.status !== 'completed') return 'notCompleted'
    if (a.quality === 'invalid') return 'invalidQuality'
    if (a.quality !== 'valid') return 'unknownOrMissingQuality'
    if (a.matched !== true) return 'unmatchedOrUnknown'
    if (
      ['baseline', 'service'].some((s) =>
        Object.values(a[s]).some((v) => v === null),
      )
    )
      return 'missingTime'
    return null
  }
  const exclusions = {
    notCompleted: 0,
    invalidQuality: 0,
    unknownOrMissingQuality: 0,
    unmatchedOrUnknown: 0,
    missingTime: 0,
  }
  attempts.forEach((a) => {
    const reason = exclusion(a)
    if (reason) exclusions[reason]++
  })
  const timeGroup = (phase) => {
    const rows = attempts.filter(
      (a) => a.phase === phase && exclusion(a) === null,
    )
    const total = (side) =>
      Object.fromEntries(
        ['setupMinutes', 'touchMinutes', 'waitMinutes'].map((k) => [
          k,
          sum(rows.map((a) => a[side][k])),
        ]),
      )
    const baseline = total('baseline'),
      service = total('service')
    const baselineTotal = sum(Object.values(baseline)),
      serviceTotal = sum(Object.values(service))
    const delta = baselineTotal - serviceTotal
    return {
      comparablePairs: rows.length,
      baseline,
      service,
      baselineTotalMinutes: baselineTotal,
      serviceTotalMinutes: serviceTotal,
      savedMinutes: rows.length ? delta : null,
      savedShare: rows.length ? ratio(delta, baselineTotal) : ratio(0, 0),
      meanSavedMinutes: rows.length ? delta / rows.length : null,
    }
  }
  const starts = new Map()
  for (const e of commercialEvents.filter((e) => e.kind === 'paid'))
    if (!starts.has(e.participantId) || e.date < starts.get(e.participantId))
      starts.set(e.participantId, e.date)
  const paid = participants.filter((p) => starts.has(p.id))
  const completedPaid = paid.filter(
    (p) => p.firstCampaign.completedDate !== null,
  )
  const mature = completedPaid.filter(
    (p) => date(p.firstCampaign.completedDate) + 30 * DAY <= asOf,
  )
  const immature = completedPaid.filter((p) => !mature.includes(p))
  const outcomes = (rows, get, yes, no) => {
    const counts = { positive: 0, negative: 0, unknown: 0, missing: 0 }
    for (const p of rows) {
      const s = get(p)
      counts[
        s === yes
          ? 'positive'
          : s === no
            ? 'negative'
            : s === 'unknown'
              ? 'unknown'
              : 'missing'
      ]++
    }
    return {
      eligible: rows.length,
      ...counts,
      confirmedShareOfEligible: ratio(counts.positive, rows.length),
      observedRate: ratio(counts.positive, counts.positive + counts.negative),
      outstanding: counts.unknown + counts.missing,
    }
  }
  const renewalEligible = paid.filter(
    (p) => p.renewal.dueDate !== null && date(p.renewal.dueDate) <= asOf,
  )
  const byKind = Object.fromEntries(
    ['quote', 'intent', 'paid'].map((kind) => {
      const rows = commercialEvents.filter((e) => e.kind === kind)
      return [
        kind,
        {
          events: rows.length,
          participants: new Set(rows.map((e) => e.participantId)).size,
          suppliedAmountSubtotal: sum(
            rows.filter((e) => e.amount !== null).map((e) => e.amount),
          ),
          missingAmount: rows.filter((e) => e.amount === null).length,
        },
      ]
    }),
  )
  const components = Object.fromEntries(
    COMPONENTS.map((k) => [
      k,
      {
        suppliedSubtotal: sum(
          costs.filter((c) => c[k] !== null).map((c) => c[k]),
        ),
        suppliedAttempts: costs.filter((c) => c[k] !== null).length,
        missingAttempts:
          attempts.length - costs.filter((c) => c[k] !== null).length,
      },
    ]),
  )
  const costComplete =
    COMPONENTS.every((k) => components[k].missingAttempts === 0) &&
    attempts.length > 0
  const suppliedCostSubtotal = sum(
    COMPONENTS.map((k) => components[k].suppliedSubtotal),
  )
  const paidAmount = byKind.paid.suppliedAmountSubtotal
  const outputs = attempts.flatMap((a) =>
    (a.outputs ?? []).map((o) => ({ ...o, quality: a.quality })),
  )
  return {
    schemaVersion: 2,
    asOf: asOfDate,
    currency: input.currency,
    evidenceBasis:
      'Manually supplied local evidence; payment/quality assertions are not independently verified by this CLI. No automatic service-data linkage.',
    tracked: {
      participants: participants.length,
      attempts: attempts.length,
      completed: attempts.filter((a) => a.status === 'completed').length,
      failed: attempts.filter((a) => a.status === 'failed').length,
      pending: attempts.filter((a) => a.status === 'pending').length,
    },
    time: {
      eligibility:
        'Completed, valid-quality, matched unique pair, all setup/touch/wait values supplied. Setup is included in total; first and repeat never pooled.',
      exclusions,
      exclusionRule:
        'First applicable reason per attempt (mutually exclusive).',
      first: timeGroup('first'),
      repeat: timeGroup('repeat'),
    },
    outputs: {
      unit: 'Individually tracked actual assets, not attempts; unknown usage stays in the denominator.',
      tracked: outputs.length,
      actualUsedOfAllTracked: ratio(
        outputs.filter((o) => o.used === true).length,
        outputs.length,
      ),
      confirmedNotUsed: outputs.filter((o) => o.used === false).length,
      unknownUseObservation: outputs.filter((o) => o.used === 'unknown').length,
      missingUseObservation: outputs.filter((o) => o.used === null).length,
      attemptsWithUnknownOutputInventory: attempts.filter(
        (a) => a.outputs === null,
      ).length,
      attemptsWithConfirmedNoOutputs: attempts.filter(
        (a) => a.outputs !== null && a.outputs.length === 0,
      ).length,
      inventoryComplete: attempts.every((a) => a.outputs !== null),
      usedWithInvalidQuality: outputs.filter(
        (o) => o.used === true && o.quality === 'invalid',
      ).length,
      usedWithUnknownOrMissingQuality: outputs.filter(
        (o) =>
          o.used === true && (o.quality === 'unknown' || o.quality === null),
      ).length,
    },
    commercial: byKind,
    cohorts: {
      paidParticipants: paid.length,
      unpaidParticipants: participants.length - paid.length,
      maturePaidParticipants: mature.length,
      paidWithoutCompletedFirstCampaign: paid.length - completedPaid.length,
      immaturePaidParticipants: immature.length,
      repeat30: outcomes(mature, (p) => p.repeat30.status, 'yes', 'no'),
      repeat30ImmatureObservedYes: immature.filter(
        (p) => p.repeat30.status === 'yes',
      ).length,
      renewal: outcomes(
        renewalEligible,
        (p) => p.renewal.status,
        'paid',
        'not_paid',
      ),
      renewalDueDateMissing: paid.filter((p) => p.renewal.dueDate === null)
        .length,
      renewalNotYetDue: paid.filter(
        (p) => p.renewal.dueDate !== null && date(p.renewal.dueDate) > asOf,
      ).length,
      interpretation:
        'Rates are descriptive, not achievements. Repeat: paid customers observed for 30 days after first campaign COMPLETION; yes means second campaign START within that window, not completion. Renewal: paid customers whose renewal due date is reached, independent of repeat maturity. Unknown/missing remain outstanding, never failures.',
    },
    variableCost: {
      scope:
        'All tracked attempts including failures and pending attempts; only manually supplied allocated variable costs, including support. Same currency and reporting window as verified payments.',
      components,
      attemptsWithNoCostRow: attempts.length - costs.length,
      suppliedCostSubtotal,
      complete: costComplete,
      totalCost: costComplete ? suppliedCostSubtotal : null,
      verifiedPaidAmount: paidAmount,
      shareOfVerifiedPaid: {
        numerator: costComplete ? suppliedCostSubtotal : null,
        denominator: paidAmount,
        ratio:
          costComplete && paidAmount > 0
            ? suppliedCostSubtotal / paidAmount
            : null,
      },
      limitation:
        'Missing cost is not zero. Quote/intent excluded from revenue. No profit or threshold achievement claim.',
    },
  }
}

export function main(argv = process.argv.slice(2)) {
  if (argv.includes('--help')) {
    console.log(
      'Usage: node scripts/pilot-evidence.mjs [--file LOCAL.json] --as-of YYYY-MM-DD\nOffline JSON report to stdout. Without --file, uses empty template. No network or writes.',
    )
    return
  }
  const options = {}
  for (let i = 0; i < argv.length; i += 2) {
    if (
      !['--file', '--as-of'].includes(argv[i]) ||
      !argv[i + 1] ||
      argv[i + 1].startsWith('--') ||
      has(options, argv[i])
    )
      fail(
        'Use --file LOCAL.json (optional) and --as-of YYYY-MM-DD (required), once each',
      )
    options[argv[i]] = argv[i + 1]
  }
  if (!options['--as-of'])
    fail('--as-of YYYY-MM-DD is required for reproducible cohort windows')
  let input = emptyTemplate()
  if (options['--file']) {
    const text = readFileSync(resolve(options['--file']), 'utf8')
    if (Buffer.byteLength(text) > 5 * 1024 * 1024)
      fail('Input exceeds small-pilot 5 MiB limit')
    input = JSON.parse(text)
  }
  console.log(JSON.stringify(summarize(input, options['--as-of']), null, 2))
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    main()
  } catch (error) {
    console.error(`Pilot evidence error: ${error.message}`)
    process.exitCode = 1
  }
}
