'use client'

import { useState, type FormEvent } from 'react'
import type { Choice, Draft } from '@/lib/growth/domain'

export interface ChoiceEditorProps {
  draft: Draft
  onSave: (choices: Choice[]) => Promise<void> | void
  disabled?: boolean
}

export function ChoiceEditor({
  draft,
  onSave,
  disabled = false,
}: ChoiceEditorProps) {
  const [choices, setChoices] = useState<Choice[]>(() =>
    draft.choices.map((choice) => ({
      ...choice,
      factIndices: [...choice.factIndices],
    })),
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const locked = disabled || saving
  function change(index: number, update: Partial<Choice>) {
    setChoices((current) =>
      current.map((choice, i) =>
        i === index ? { ...choice, ...update } : choice,
      ),
    )
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (locked) return
    setSaving(true)
    setError('')
    try {
      // Emit only the allowlisted shape; never the draft, copy, photo or assets.
      await onSave(
        choices.map((choice, index) => ({
          channel: draft.choices[index].channel,
          factIndices: [...choice.factIndices],
          headlineStyle: choice.headlineStyle,
          cta: choice.cta,
        })),
      )
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Could not save these choices. Please try again.',
      )
    } finally {
      setSaving(false)
    }
  }
  return (
    <form onSubmit={submit} className="stack">
      <div>
        <p className="eyebrow">Free local edit</p>
        <h3>Edit presentation choices</h3>
        <p>
          Re-layout the existing campaign using your owner-confirmed facts. This
          is an edit, not new AI generation: no provider call, extra designs or
          campaign allowance. Saving creates a new version that you must review
          and approve again. Owner confirmation is not independent proof of a
          claim.
        </p>
      </div>
      {choices.map((choice, index) => (
        <fieldset key={choice.channel} disabled={locked} className="copy-card">
          <legend>{choice.channel.toUpperCase()} choices</legend>
          <div className="form-grid">
            <label>
              Headline style
              <select
                value={choice.headlineStyle}
                onChange={(event) => {
                  const value = event.target.value
                  if (value === 'offer' || value === 'brand')
                    change(index, { headlineStyle: value })
                }}
              >
                <option value="offer">Offer name</option>
                <option value="brand">Business and offer name</option>
              </select>
            </label>
            <label>
              Call to action
              <select
                value={choice.cta}
                onChange={(event) => {
                  const value = event.target.value
                  if (
                    value === 'explore' ||
                    value === 'learn' ||
                    value === 'shop'
                  )
                    change(index, { cta: value })
                }}
              >
                <option value="explore">Explore the offer</option>
                <option value="learn">Learn more</option>
                <option value="shop">Shop the offer</option>
              </select>
            </label>
          </div>
          <p className="micro">
            Choose up to three of your existing confirmed facts. No new claims
            can be entered here.
          </p>
          {draft.profile.confirmedFacts.length ? (
            draft.profile.confirmedFacts.map((fact, factIndex) => (
              <label className="check-row" key={factIndex}>
                <input
                  type="checkbox"
                  checked={choice.factIndices.includes(factIndex)}
                  disabled={
                    locked ||
                    (!choice.factIndices.includes(factIndex) &&
                      choice.factIndices.length >= 3)
                  }
                  onChange={(event) =>
                    change(index, {
                      factIndices: event.target.checked
                        ? [...choice.factIndices, factIndex]
                        : choice.factIndices.filter(
                            (value) => value !== factIndex,
                          ),
                    })
                  }
                />
                {fact}
              </label>
            ))
          ) : (
            <p className="micro">
              No confirmed facts supplied. Only neutral offer and price copy is
              available.
            </p>
          )}
        </fieldset>
      ))}
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="button secondary" disabled={locked}>
        {saving ? 'Saving local edit…' : 'Review changes'}
      </button>
    </form>
  )
}
