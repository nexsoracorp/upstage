import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { emptyTemplate, summarize, validate, date } from './pilot-evidence.mjs'

// Synthetic unit-test fixtures only. NOT customer records or measured pilot results.
const AS_OF = '2026-12-08'
const participant = (id) => ({
  id,
  firstCampaign: { completedDate: '2026-11-01', evidenceId: `done_${id}` },
  repeat30: { status: null, date: null, evidenceId: null },
  renewal: { dueDate: null, status: null, date: null, paymentId: null },
})
const payment = (id, participantId, date = '2026-11-01', amount = 100) => ({
  id,
  participantId,
  date,
  kind: 'paid',
  amount,
  evidenceId: `ev_${id}`,
})
const attempt = (id, participantId = 'p_A', phase = 'first') => ({
  id,
  participantId,
  date: '2026-11-02',
  phase,
  status: 'completed',
  quality: 'valid',
  matched: true,
  outputs: [{ id: `out_${id}`, kind: 'email', used: true }],
  comparisonId: `pair_${id}`,
  baseline: { setupMinutes: 5, touchMinutes: 20, waitMinutes: 15 },
  service: { setupMinutes: 10, touchMinutes: 8, waitMinutes: 2 },
})
const fixture = () => ({
  ...emptyTemplate(),
  participants: [participant('p_A')],
  attempts: [attempt('a_A')],
})
const cost = (id, attemptId) => ({
  id,
  attemptId,
  api: 1,
  software: 2,
  support: 3,
  other: 0,
})

test('empty shipped template has explicitly no records and no false zero-denominator achievement', () => {
  const shipped = JSON.parse(
    readFileSync(
      new URL('../docs/pilot-template.json', import.meta.url),
      'utf8',
    ),
  )
  assert.deepEqual(shipped, emptyTemplate())
  const r = summarize(shipped, AS_OF)
  assert.equal(r.tracked.attempts, 0)
  assert.deepEqual(r.outputs.actualUsedOfAllTracked, {
    numerator: 0,
    denominator: 0,
    ratio: null,
  })
  assert.equal(r.time.first.savedMinutes, null)
  assert.equal(r.cohorts.repeat30.observedRate.ratio, null)
  assert.equal(r.variableCost.totalCost, null)
  assert.equal(r.variableCost.shareOfVerifiedPaid.ratio, null)
})

test('first and repeat distinguish setup, touch, wait and do not pool', () => {
  const d = fixture()
  d.attempts.push(attempt('a_B', 'p_A', 'repeat'))
  d.attempts[1].service = { setupMinutes: 0, touchMinutes: 8, waitMinutes: 2 }
  const r = summarize(d, AS_OF)
  assert.equal(r.time.first.baselineTotalMinutes, 40)
  assert.equal(r.time.first.serviceTotalMinutes, 20)
  assert.equal(r.time.first.service.setupMinutes, 10)
  assert.equal(r.time.first.savedShare.ratio, 0.5)
  assert.equal(r.time.repeat.serviceTotalMinutes, 10)
  assert.equal(r.time.repeat.savedShare.ratio, 0.75)
})

test('invalid, unmatched, failed, unknown quality and incomplete timings honestly excluded; all attempts retained', () => {
  const d = fixture()
  for (const n of ['invalid', 'unmatched', 'failed', 'missing', 'unknown'])
    d.attempts.push(attempt(`a_${n}`))
  d.attempts[1].quality = 'invalid' // actual use may be observed despite bad quality
  d.attempts[2].matched = false
  d.attempts[3].status = 'failed'
  d.attempts[3].outputs = []
  d.attempts[4].service.waitMinutes = null
  d.attempts[5].quality = 'unknown'
  d.attempts[5].outputs[0].used = null
  const r = summarize(d, AS_OF)
  assert.equal(r.time.first.comparablePairs, 1)
  assert.deepEqual(r.time.exclusions, {
    notCompleted: 1,
    invalidQuality: 1,
    unknownOrMissingQuality: 1,
    unmatchedOrUnknown: 1,
    missingTime: 1,
  })
  assert.deepEqual(r.outputs.actualUsedOfAllTracked, {
    numerator: 4,
    denominator: 5,
    ratio: 4 / 5,
  })
  assert.equal(r.outputs.usedWithInvalidQuality, 1)
  assert.equal(r.outputs.missingUseObservation, 1)
})

test('time zero baseline is undefined percentage; slower service preserves negative saving', () => {
  const d = fixture()
  d.attempts[0].baseline = { setupMinutes: 0, touchMinutes: 0, waitMinutes: 0 }
  const r = summarize(d, AS_OF)
  assert.equal(r.time.first.savedMinutes, -20)
  assert.deepEqual(r.time.first.savedShare, {
    numerator: -20,
    denominator: 0,
    ratio: null,
  })
})

test('mature paid cohorts include missing and unknown but never quotes/intents or immature positives', () => {
  const d = emptyTemplate()
  d.participants = ['yes', 'no', 'unknown', 'missing', 'young', 'quote'].map(
    (x) => participant(`p_${x}`),
  )
  d.commercialEvents = d.participants
    .slice(0, 5)
    .map((p, i) =>
      payment(`pay_${i}`, p.id, i === 4 ? '2026-11-20' : '2026-11-01'),
    )
  d.commercialEvents.push(
    { ...payment('q_A', 'p_quote'), kind: 'quote', evidenceId: null },
    { ...payment('i_A', 'p_quote'), kind: 'intent', evidenceId: null },
  )
  d.participants[0].repeat30 = {
    status: 'yes',
    date: '2026-11-10',
    evidenceId: 'obs_yes',
  }
  d.participants[1].repeat30 = {
    status: 'no',
    date: '2026-12-01',
    evidenceId: 'obs_no',
  }
  d.participants[2].repeat30.status = 'unknown'
  d.participants[4].firstCampaign.completedDate = '2026-11-20'
  d.participants[4].repeat30 = {
    status: 'yes',
    date: '2026-11-21',
    evidenceId: 'obs_young',
  }
  const r = summarize(d, AS_OF)
  assert.equal(r.cohorts.maturePaidParticipants, 4)
  assert.equal(r.cohorts.immaturePaidParticipants, 1)
  assert.equal(r.cohorts.repeat30.unknown, 1)
  assert.equal(r.cohorts.repeat30.missing, 1)
  assert.equal(r.cohorts.repeat30.outstanding, 2)
  assert.deepEqual(r.cohorts.repeat30.confirmedShareOfEligible, {
    numerator: 1,
    denominator: 4,
    ratio: 0.25,
  })
  assert.deepEqual(r.cohorts.repeat30.observedRate, {
    numerator: 1,
    denominator: 2,
    ratio: 0.5,
  })
  assert.equal(r.cohorts.repeat30ImmatureObservedYes, 1)
  assert.equal(r.commercial.paid.suppliedAmountSubtotal, 500)
})

test('30-day maturity boundary is UTC calendar-based', () => {
  const d = fixture()
  d.commercialEvents = [payment('pay_A', 'p_A', '2026-10-01')]
  d.participants[0].firstCampaign.completedDate = '2026-11-08'
  assert.equal(summarize(d, '2026-12-07').cohorts.maturePaidParticipants, 0)
  assert.equal(summarize(d, '2026-12-08').cohorts.maturePaidParticipants, 1)
})

test('renewal includes all paid due cohorts, independent of 30-day campaign maturity; requires separate verified later payment', () => {
  const d = emptyTemplate()
  d.participants = [
    'paid',
    'no',
    'unknown',
    'missing',
    'future',
    'noDue',
    'young',
  ].map((x) => participant(`p_${x}`))
  d.commercialEvents = d.participants.map((p, i) =>
    payment(`pay_${i}`, p.id, i === 6 ? '2026-11-20' : '2026-11-01'),
  )
  d.commercialEvents.push(payment('renew_A', 'p_paid', '2026-12-01'))
  d.participants[0].renewal = {
    dueDate: '2026-12-01',
    status: 'paid',
    date: '2026-12-01',
    paymentId: 'renew_A',
  }
  d.participants[1].renewal = {
    dueDate: '2026-12-01',
    status: 'not_paid',
    date: AS_OF,
    paymentId: null,
  }
  d.participants[2].renewal = {
    dueDate: '2026-12-01',
    status: 'unknown',
    date: null,
    paymentId: null,
  }
  d.participants[3].renewal.dueDate = '2026-12-01'
  d.participants[4].renewal.dueDate = '2027-01-01'
  d.participants[6].firstCampaign.completedDate = '2026-12-01'
  d.participants[6].renewal.dueDate = '2026-12-01'
  const r = summarize(d, AS_OF)
  assert.equal(r.cohorts.renewal.eligible, 5)
  assert.equal(r.cohorts.renewal.positive, 1)
  assert.equal(r.cohorts.renewal.negative, 1)
  assert.equal(r.cohorts.renewal.outstanding, 3)
  assert.equal(r.cohorts.renewalNotYetDue, 1)
  assert.equal(r.cohorts.renewalDueDateMissing, 1)
  d.participants[0].renewal.paymentId = 'pay_0'
  assert.throws(() => validate(d, AS_OF), /separate later verified payment/)
})

test('costs count failed attempts and supplied support; no inferred missing zero', () => {
  const d = fixture()
  d.attempts.push({ ...attempt('a_fail'), status: 'failed', outputs: [] })
  d.commercialEvents = [payment('pay_A', 'p_A')]
  d.costs = [cost('c_A', 'a_A')]
  let r = summarize(d, AS_OF)
  assert.equal(r.variableCost.components.support.missingAttempts, 1)
  assert.equal(r.variableCost.suppliedCostSubtotal, 6)
  assert.equal(r.variableCost.totalCost, null)
  assert.equal(r.variableCost.shareOfVerifiedPaid.ratio, null)
  d.costs.push(cost('c_fail', 'a_fail'))
  r = summarize(d, AS_OF)
  assert.equal(r.variableCost.totalCost, 12)
  assert.deepEqual(r.variableCost.shareOfVerifiedPaid, {
    numerator: 12,
    denominator: 100,
    ratio: 0.12,
  })
  d.costs[1].support = null
  assert.equal(summarize(d, AS_OF).variableCost.totalCost, null)
  d.costs[1].support = 0
  assert.equal(summarize(d, AS_OF).variableCost.totalCost, 9)
  d.commercialEvents = []
  assert.equal(summarize(d, AS_OF).variableCost.shareOfVerifiedPaid.ratio, null)
})

test('strict calendar dates reject rollover, timezone timestamps and future observations', () => {
  for (const v of [
    '2026-02-29',
    '2026-04-31',
    '2026-13-01',
    '2026-1-01',
    '2026-12-08T00:00:00Z',
    '1899-12-31',
    null,
  ])
    assert.throws(() => date(v))
  assert.equal(date('2024-02-29'), Date.UTC(2024, 1, 29))
  const d = fixture()
  d.attempts[0].date = '2026-12-09'
  assert.throws(() => validate(d, AS_OF), /future observation/)
})

test('IDs, references, duplicate evidence/pairs, schema and numeric fields are strict', () => {
  const cases = [
    [
      (d) => {
        d.participants[0].id = 'someone@example.com'
      },
      /opaque ID/,
    ],
    [
      (d) => {
        d.participants.push(participant('p_A'))
      },
      /duplicate ID/,
    ],
    [
      (d) => {
        d.attempts[0].participantId = 'p_missing'
      },
      /unknown participants/,
    ],
    [
      (d) => {
        d.attempts.push({ ...attempt('a_B'), comparisonId: 'pair_a_A' })
      },
      /duplicate comparisonId/,
    ],
    [
      (d) => {
        d.attempts[0].service.touchMinutes = -1
      },
      /nonnegative/,
    ],
    [
      (d) => {
        d.attempts[0].service.touchMinutes = Infinity
      },
      /finite/,
    ],
    [
      (d) => {
        delete d.attempts[0].service.touchMinutes
      },
      /missing field/,
    ],
    [
      (d) => {
        d.participants[0].email = 'not-allowed'
      },
      /unsupported field/,
    ],
    [
      (d) => {
        d.commercialEvents = [payment('pay_A', 'p_A', '2026-11-01', 0)]
      },
      /positive amount/,
    ],
    [
      (d) => {
        d.commercialEvents = [
          payment('pay_A', 'p_A'),
          { ...payment('pay_B', 'p_A'), evidenceId: 'ev_pay_A' },
        ]
      },
      /duplicate payment evidence/,
    ],
    [
      (d) => {
        d.costs = [cost('c_A', 'a_A'), cost('c_B', 'a_A')]
      },
      /one aggregate/,
    ],
  ]
  for (const [mutate, match] of cases) {
    const d = fixture()
    mutate(d)
    assert.throws(() => validate(d, AS_OF), match)
  }
})

test('repeat measures second campaign START within 30 days of first COMPLETION, not payment', () => {
  const d = fixture()
  d.commercialEvents = [payment('pay_A', 'p_A')]
  for (const v of ['2026-10-31', '2026-12-02']) {
    d.participants[0].repeat30 = { status: 'yes', date: v, evidenceId: 'obs_A' }
    assert.throws(() => validate(d, AS_OF), /days 0–30/)
  }
  d.participants[0].repeat30 = {
    status: 'no',
    date: '2026-11-30',
    evidenceId: 'obs_A',
  }
  assert.throws(() => validate(d, AS_OF), /completed 30-day/)
  d.participants[0].repeat30 = {
    status: 'yes',
    date: '2026-12-01',
    evidenceId: 'obs_A',
  }
  assert.doesNotThrow(() => validate(d, AS_OF))
  d.commercialEvents = []
  assert.throws(() => validate(d, AS_OF), /verified paid start/)
})

test('CLI succeeds offline with empty template and rejects malformed options/files cleanly', () => {
  const script = new URL('./pilot-evidence.mjs', import.meta.url).pathname
  const run = (args) =>
    spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
  const ok = run(['--as-of', AS_OF])
  assert.equal(ok.status, 0)
  assert.equal(JSON.parse(ok.stdout).tracked.attempts, 0)
  assert.equal(run(['--help']).status, 0)
  for (const args of [
    [],
    ['--as-of', '2026-02-30'],
    ['--network', 'yes'],
    ['--as-of', AS_OF, '--as-of', AS_OF],
    ['--file', '/no/such/file', '--as-of', AS_OF],
  ]) {
    const result = run(args)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /Pilot evidence error:/)
    assert.equal(result.stdout, '')
  }
})

test('one attempt can produce email/social/ad and multiple images; failures without assets are not outputs', () => {
  const d = fixture()
  d.attempts[0].outputs = [
    { id: 'o_email', kind: 'email', used: true },
    { id: 'o_social', kind: 'social', used: false },
    { id: 'o_ad', kind: 'ad', used: true },
    { id: 'o_image1', kind: 'image', used: 'unknown' },
    { id: 'o_image2', kind: 'image', used: null },
  ]
  d.attempts.push(
    { ...attempt('a_fail'), status: 'failed', outputs: [] },
    { ...attempt('a_pending'), status: 'pending', outputs: [] },
  )
  const r = summarize(d, AS_OF)
  assert.equal(r.tracked.attempts, 3)
  assert.equal(r.outputs.tracked, 5)
  assert.deepEqual(r.outputs.actualUsedOfAllTracked, {
    numerator: 2,
    denominator: 5,
    ratio: 0.4,
  })
  assert.equal(r.outputs.confirmedNotUsed, 1)
  assert.equal(r.outputs.unknownUseObservation, 1)
  assert.equal(r.outputs.missingUseObservation, 1)
  assert.equal(r.outputs.attemptsWithConfirmedNoOutputs, 2)
  assert.equal(r.outputs.inventoryComplete, true)
})

test('no outputs is not one unused asset; unknown inventory is disclosed, not invented', () => {
  const d = fixture()
  d.attempts[0].outputs = []
  assert.deepEqual(summarize(d, AS_OF).outputs.actualUsedOfAllTracked, {
    numerator: 0,
    denominator: 0,
    ratio: null,
  })
  d.attempts[0].outputs = null
  const r = summarize(d, AS_OF)
  assert.equal(r.outputs.tracked, 0)
  assert.equal(r.outputs.actualUsedOfAllTracked.ratio, null)
  assert.equal(r.outputs.attemptsWithUnknownOutputInventory, 1)
  assert.equal(r.outputs.attemptsWithConfirmedNoOutputs, 0)
  assert.equal(r.outputs.inventoryComplete, false)
  // A failed multi-asset task may still yield a usable partial asset; do not infer assets from status.
  d.attempts[0].status = 'failed'
  d.attempts[0].outputs = [{ id: 'o_partial', kind: 'image', used: true }]
  assert.equal(summarize(d, AS_OF).outputs.actualUsedOfAllTracked.ratio, 1)
})

test('output IDs, usage unknowns, fractions and inventory shapes are strictly validated', () => {
  const cases = [
    [
      (d) => {
        d.attempts[0].outputs[0].used = 0.5
      },
      /output.used/,
    ],
    [
      (d) => {
        d.attempts[0].outputs[0].used = 'yes'
      },
      /output.used/,
    ],
    [
      (d) => {
        d.attempts[0].outputs[0].kind = null
      },
      /output.kind/,
    ],
    [
      (d) => {
        d.attempts[0].outputs[0].count = 1.5
      },
      /unsupported field/,
    ],
    [
      (d) => {
        d.attempts[0].outputs = 1.5
      },
      /array/,
    ],
    [
      (d) => {
        d.attempts[0].outputs = [null]
      },
      /object required/,
    ],
    [
      (d) => {
        delete d.attempts[0].outputs
      },
      /missing field/,
    ],
    [
      (d) => {
        delete d.attempts[0].outputs[0].used
      },
      /missing field/,
    ],
    [
      (d) => {
        d.attempts.push({
          ...attempt('a_second'),
          outputs: structuredClone(d.attempts[0].outputs),
        })
      },
      /duplicate output ID/,
    ],
    [
      (d) => {
        d.schemaVersion = 1
      },
      /manually migrate/,
    ],
    [
      (d) => {
        d.participants[0].firstCampaign.evidenceId = null
      },
      /supplied together/,
    ],
    [
      (d) => {
        d.participants[0].repeat30.status = 'maybe'
      },
      /repeat30.status/,
    ],
    [
      (d) => {
        d.participants[0].renewal.status = 'yes'
      },
      /renewal.status/,
    ],
  ]
  for (const [mutate, match] of cases) {
    const d = fixture()
    mutate(d)
    assert.throws(() => validate(d, AS_OF), match)
  }
  const d = fixture()
  d.attempts[0].service.touchMinutes = 0.5 // fractional measured minutes are legitimate, not fractional assets
  d.commercialEvents = [payment('pay_fraction', 'p_A', '2026-11-01', 100.5)]
  assert.doesNotThrow(() => validate(d, AS_OF))
})

test('payment age does not start campaign observation; second start needs no second completion', () => {
  const d = fixture()
  d.commercialEvents = [payment('pay_old', 'p_A', '2026-10-01')]
  d.participants[0].firstCampaign.completedDate = '2026-12-01'
  d.participants[0].repeat30 = {
    status: 'yes',
    date: '2026-12-02',
    evidenceId: 'second_started',
  }
  // Only the first attempt exists; campaign start evidence is manually checked independently.
  let r = summarize(d, AS_OF)
  assert.equal(r.cohorts.repeat30.eligible, 0)
  assert.equal(r.cohorts.immaturePaidParticipants, 1)
  assert.equal(r.cohorts.repeat30ImmatureObservedYes, 1)
  d.participants[0].repeat30 = {
    status: 'no',
    date: AS_OF,
    evidenceId: 'obs_early',
  }
  assert.throws(() => validate(d, AS_OF), /completed 30-day/)
  d.participants[0].repeat30 = { status: null, date: null, evidenceId: null }
  d.participants[0].firstCampaign = { completedDate: null, evidenceId: null }
  r = summarize(d, AS_OF)
  assert.equal(r.cohorts.paidWithoutCompletedFirstCampaign, 1)
  assert.equal(r.cohorts.repeat30.eligible, 0)
  d.participants[0].repeat30 = {
    status: 'yes',
    date: AS_OF,
    evidenceId: 'obs_no_first',
  }
  assert.throws(() => validate(d, AS_OF), /first completed campaign/)
})

test('young due actual renewal counts, future due early payment does not enter due denominator', () => {
  const d = emptyTemplate()
  d.participants = ['young', 'future', 'noFirst'].map((x) =>
    participant(`p_${x}`),
  )
  d.commercialEvents = d.participants.flatMap((p, i) => [
    payment(`start_${i}`, p.id, '2026-12-01'),
    payment(`renew_${i}`, p.id, '2026-12-05'),
  ])
  d.participants.forEach((p, i) => {
    p.firstCampaign.completedDate = '2026-12-01'
    p.renewal = {
      dueDate: i === 1 ? '2027-01-01' : AS_OF,
      status: 'paid',
      date: '2026-12-05',
      paymentId: `renew_${i}`,
    }
  })
  d.participants[2].firstCampaign = { completedDate: null, evidenceId: null }
  const r = summarize(d, AS_OF)
  assert.equal(r.cohorts.repeat30.eligible, 0)
  assert.equal(r.cohorts.renewal.eligible, 2)
  assert.deepEqual(r.cohorts.renewal.confirmedShareOfEligible, {
    numerator: 2,
    denominator: 2,
    ratio: 1,
  })
  assert.equal(r.cohorts.renewalNotYetDue, 1)
  assert.equal(r.cohorts.paidWithoutCompletedFirstCampaign, 1)
  d.commercialEvents.find((e) => e.id === 'renew_0').kind = 'intent'
  assert.throws(() => validate(d, AS_OF), /separate later verified payment/)
})

test('same-day distinct second campaign start is allowed with manual evidence; due date boundary is inclusive', () => {
  const d = fixture()
  d.commercialEvents = [payment('pay_A', 'p_A', '2026-10-01')]
  d.participants[0].repeat30 = {
    status: 'yes',
    date: '2026-11-01',
    evidenceId: 'distinct_second_start',
  }
  d.participants[0].renewal.dueDate = AS_OF
  assert.equal(summarize(d, '2026-12-07').cohorts.renewal.eligible, 0)
  const r = summarize(d, AS_OF)
  assert.equal(r.cohorts.repeat30.positive, 1)
  assert.equal(r.cohorts.renewal.eligible, 1)
  assert.equal(r.cohorts.renewal.missing, 1)
  assert.deepEqual(r.cohorts.renewal.observedRate, {
    numerator: 0,
    denominator: 0,
    ratio: null,
  })
  assert.deepEqual(r.cohorts.renewal.confirmedShareOfEligible, {
    numerator: 0,
    denominator: 1,
    ratio: 0,
  })
})
