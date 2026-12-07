import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import {
  exportData,
  reviseDraft,
  validateDraft,
  type Brief,
  type Choice,
  type Profile,
  type SafePhoto,
} from './domain'

const profile: Profile = {
  businessName: 'Willow Studio',
  offerName: 'Everyday tote',
  audience: 'PRIVATE AUDIENCE',
  brandVoice: 'PRIVATE VOICE',
  confirmedFacts: ['Made from cotton', 'Two interior pockets'],
  priceCents: 6000,
  unitCostCents: 2600,
  shippingCents: 0,
  feesCents: 0,
  adCostCents: 1200,
}
const brief: Brief = {
  goal: 'PRIVATE GOAL',
  channels: ['ad', 'social', 'email'],
  discountPercent: 10,
  designCount: 6,
}
const choices: Choice[] = brief.channels.map((channel) => ({
  channel,
  factIndices: [0, 1],
  headlineStyle: 'offer',
  cta: 'explore',
}))

function decodedDownload(html: string, filename: string): string {
  const link = html.match(
    new RegExp(
      `download="${filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*href="data:[^,]+,([^\"]+)"`,
    ),
  )
  expect(link, filename).not.toBeNull()
  return Buffer.from(link![1], 'base64').toString('utf8')
}

describe('pre-release deterministic English channel copy', () => {
  it('provides distinct ad primary text, line-based social caption, and complete email', () => {
    const draft = reviseDraft(profile, brief, choices)
    const [ad, social, email] = draft.copy
    expect(ad).toMatchObject({
      headline: 'Everyday tote',
      body: 'Discover Everyday tote from Willow Studio.\nMade from cotton\nTwo interior pockets\nPrice: $54.00 (10% off $60.00).',
      cta: 'Explore the offer',
    })
    expect(social.body).toBe(
      'A closer look at Everyday tote.\n• Made from cotton\n• Two interior pockets\n\nWillow Studio · Price: $54.00 (10% off $60.00).',
    )
    expect(email.headline).toBe('Explore Everyday tote')
    expect(email.body).toBe(
      'Hi there,\n\nTake a look at Everyday tote from Willow Studio.\n\nMade from cotton\nTwo interior pockets\n\nPrice: $54.00 (10% off $60.00).\n\nExplore the offer\n\nBest,\nWillow Studio',
    )
    expect(new Set(draft.copy.map((copy) => copy.body)).size).toBe(3)
  })

  it('uses only selected facts and constrained CTA and headline options', () => {
    const draft = reviseDraft(
      profile,
      brief,
      choices.map((choice) => ({
        ...choice,
        factIndices: [1],
        headlineStyle: 'brand',
        cta: 'shop',
      })),
    )
    expect(draft.copy[0].headline).toBe('Willow Studio — Everyday tote')
    expect(draft.copy[2].headline).toBe('Explore Willow Studio — Everyday tote')
    for (const copy of draft.copy) {
      expect(copy.body).toContain('Two interior pockets')
      expect(copy.body).not.toContain('Made from cotton')
      expect(copy.cta).toBe('Shop the offer')
    }
  })

  it('keeps empty-fact copy neutral without invented scarcity, results, links or guarantees', () => {
    const p = { ...profile, confirmedFacts: [] }
    const draft = reviseDraft(
      p,
      brief,
      choices.map((choice) => ({ ...choice, factIndices: [] })),
    )
    expect(draft.copy.map((copy) => copy.body).join('\n')).not.toMatch(
      /guarantee|best seller|limited|hurry|reviews|https?:|free shipping|perfect for|PRIVATE/i,
    )
    expect(draft.copy[2].body).toContain('Hi there,\n\nTake a look')
    expect(draft.copy[2].body).toContain('Best,\nWillow Studio')
  })

  it.each([0, 100, 12.5])(
    'uses the same authoritative rounded price at %s percent discount',
    (discountPercent) => {
      const b = { ...brief, discountPercent }
      const draft = reviseDraft(profile, b, choices)
      const price = `$${(Math.round(profile.priceCents * (1 - discountPercent / 100)) / 100).toFixed(2)}`
      for (const copy of draft.copy) {
        expect(copy.body).toContain(`Price: ${price}`)
        if (!discountPercent) expect(copy.body).not.toContain('% off')
        else expect(copy.body).toContain(`${discountPercent}% off $60.00`)
      }
    },
  )

  it.each([
    'Only $20 today',
    'Price USD 20',
    'Price 20 USD',
    'Save 90%',
    'Save 90 percent',
  ])(
    'omits explicit free-text pricing rather than publishing a contradiction: %s',
    (fact) => {
      const p = { ...profile, confirmedFacts: [fact, 'Two interior pockets'] }
      const draft = reviseDraft(p, brief, choices)
      for (const copy of draft.copy) {
        expect(copy.body).not.toContain(fact)
        expect(copy.body).toContain('Two interior pockets')
        expect(copy.body).toContain('Price: $54.00 (10% off $60.00).')
        expect(copy.factIndices).toEqual([0, 1])
      }
      expect(draft.profile.confirmedFacts[0]).toBe(fact)
      expect(draft.warnings.join(' ')).toContain('were omitted')
      expect(draft.warnings.join(' ')).toContain(
        'semantic contradictions are not checked',
      )
      expect(validateDraft(p, brief, draft)).toEqual(draft)
    },
  )

  it('does not perform arbitrary semantic rejection of numeric product details', () => {
    const p = {
      ...profile,
      confirmedFacts: ['Two pockets, 30 cm wide', 'Model 2026'],
    }
    const draft = reviseDraft(p, brief, choices)
    expect(
      draft.copy.every((copy) =>
        p.confirmedFacts.every((fact) => copy.body.includes(fact)),
      ),
    ).toBe(true)
    expect(draft.warnings.join(' ')).not.toContain('were omitted')
  })

  it('is deterministic, does not mutate inputs, makes no network calls and rejects tampering', () => {
    const snapshot = structuredClone({ profile, brief, choices })
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    try {
      const draft = reviseDraft(profile, brief, choices)
      expect(reviseDraft(profile, brief, choices)).toEqual(draft)
      expect(validateDraft(profile, brief, structuredClone(draft))).toEqual(
        draft,
      )
      const dirty = structuredClone(draft)
      dirty.copy[2].body += '\nGuaranteed results'
      expect(() => validateDraft(profile, brief, dirty)).toThrow()
      expect({ profile, brief, choices }).toEqual(snapshot)
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('exports complete channel formats with exactly one email CTA before its closing', () => {
    const draft = reviseDraft(profile, brief, choices)
    const html = exportData(profile, brief, draft).body
    const ad = decodedDownload(html, 'ad-copy.txt')
    expect(ad).toContain('Headline: Everyday tote\n\nPrimary text:\nDiscover')
    expect(ad).toContain('Call to action: Explore the offer')
    const social = decodedDownload(html, 'social-copy.txt')
    expect(social).toContain('• Made from cotton\n• Two interior pockets')
    expect(social.endsWith('Explore the offer')).toBe(true)
    const email = decodedDownload(html, 'email-copy.txt')
    expect(
      email.startsWith('Subject: Explore Everyday tote\n\nHi there,'),
    ).toBe(true)
    expect(email.match(/Explore the offer/g)).toHaveLength(1)
    expect(email.endsWith('Explore the offer\n\nBest,\nWillow Studio')).toBe(
      true,
    )
    expect(decodedDownload(html, 'copy.txt')).toContain(email)
  })

  it('keeps private inputs, economics and archive downloads outside the public-files area', () => {
    const draft = reviseDraft(profile, brief, choices)
    const html = exportData(profile, brief, draft).body
    const boundary = html.indexOf('<details id="private-campaign-data">')
    expect(boundary).toBeGreaterThan(html.indexOf('download="email-copy.txt"'))
    const publicArea = html.slice(
      html.indexOf('<section id="public-files">'),
      boundary,
    )
    for (const privateText of [
      'PRIVATE AUDIENCE',
      'PRIVATE VOICE',
      'PRIVATE GOAL',
      'unitCostCents',
      'requiredVolumeLiftPercent',
      'download="campaign.json"',
      'download="economics.json"',
    ]) {
      expect(publicArea).not.toContain(privateText)
      expect(html.slice(boundary)).toContain(privateText)
    }
    expect(decodedDownload(html, 'campaign.json')).toBe(
      JSON.stringify(draft, null, 2),
    )
    for (const file of [
      'ad-copy.txt',
      'social-copy.txt',
      'email-copy.txt',
      'copy.txt',
      'design-1.svg',
    ]) {
      expect(decodedDownload(html, file)).not.toMatch(
        /PRIVATE|unitCostCents|requiredVolumeLiftPercent/,
      )
    }
    expect(html).toContain('even when the private section is collapsed')
  })

  it('preserves SVG sizes, the first-two photo snapshots and offline PNG behavior', () => {
    const bytes = Buffer.from([255, 216, 255, 217])
    const photo: SafePhoto = {
      id: 'photo',
      dataUrl: `data:image/jpeg;base64,${bytes.toString('base64')}`,
      checksum: createHash('sha256').update(bytes).digest('hex'),
      width: 1,
      height: 1,
      mimeType: 'image/jpeg',
      bytes: bytes.length,
    }
    for (const withPhoto of [false, true]) {
      const draft = reviseDraft(
        profile,
        brief,
        choices,
        withPhoto ? photo : undefined,
      )
      expect(draft.assets.map((asset) => [asset.width, asset.height])).toEqual(
        Array.from({ length: 6 }, (_, i) => [
          1080,
          (withPhoto && i < 2) || i % 2 ? 1350 : 1080,
        ]),
      )
      draft.assets.forEach((asset, i) => {
        expect(asset.svg).toContain(
          `width="${asset.width}" height="${asset.height}"`,
        )
        expect(asset.svg.includes(photo.dataUrl)).toBe(withPhoto && i < 2)
      })
      const html = exportData(profile, brief, draft).body
      expect(html.match(/data-png="svg-/g)).toHaveLength(6)
      expect(html).toContain(
        'canvas.width=image.naturalWidth;canvas.height=image.naturalHeight',
      )
      expect(html).toContain('canvas.toBlob')
      expect(html).toContain('connect-src &#39;none&#39;')
      expect(decodedDownload(html, 'design-1.svg')).toBe(draft.assets[0].svg)
    }
  })
})
