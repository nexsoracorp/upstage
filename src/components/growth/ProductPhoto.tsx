'use client'

import { useId, useRef, useState } from 'react'

export interface ProductPhotoProps {
  value?: string | null
  onChange: (id: string | null) => void
  disabled?: boolean
}

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024
const safeId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Only uploads to this app; the selected image is not sent to a language model. */
export function ProductPhoto({
  value,
  onChange,
  disabled = false,
}: ProductPhotoProps) {
  const inputId = useId(),
    hintId = useId()
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [failedPreview, setFailedPreview] = useState<string | null>(null)
  const inFlight = useRef(false)
  const selected = value && safeId.test(value) ? value : null

  async function upload(file: File | undefined) {
    if (!file || disabled || inFlight.current) return
    setError('')
    if (!file.size || file.size > MAX_UPLOAD_BYTES) {
      setError('Choose a photo up to 8 MB.')
      return
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Use a PNG, JPG, or WebP still image.')
      return
    }
    inFlight.current = true
    setBusy(true)
    try {
      const form = new FormData()
      form.set('file', file)
      form.set('role', 'photo')
      const response = await fetch('/api/media/files', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        body: form,
      })
      const data = await response.json().catch(() => null)
      if (!response.ok)
        throw new Error(
          typeof data?.error === 'string'
            ? data.error
            : 'Photo upload failed. Please try again.',
        )
      if (typeof data?.file?.id !== 'string' || !safeId.test(data.file.id))
        throw new Error(
          'The upload response was incomplete. Refresh before trying again.',
        )
      setFailedPreview(null)
      onChange(data.file.id)
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Could not upload the photo. Please try again.',
      )
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return (
    <section
      className="product-photo"
      aria-label="Product photo"
      aria-busy={busy}
    >
      <label htmlFor={inputId}>Product photo (optional)</label>
      <p id={hintId}>
        PNG, JPG, or WebP still image, up to 8 MB. Used in approval previews and
        exports only, never sent to the language model.
      </p>
      {selected && failedPreview !== selected && (
        <div>
          {/* Authenticated same-origin private GET, not an external or public image URL. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/media/files/${encodeURIComponent(selected)}`}
            alt="Selected product photo"
            width={240}
            height={180}
            style={{ objectFit: 'contain', maxWidth: '100%' }}
            onError={() => setFailedPreview(selected)}
          />
        </div>
      )}
      {selected && failedPreview === selected && (
        <p role="alert">
          This saved photo could not be loaded. Sign in again or select another
          photo.
        </p>
      )}
      <input
        id={inputId}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        disabled={disabled || busy}
        aria-describedby={hintId}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          void upload(file)
        }}
      />
      {value && (
        <button
          type="button"
          disabled={disabled || busy}
          onClick={() => {
            setError('')
            setFailedPreview(null)
            onChange(null)
          }}
        >
          Remove selection
        </button>
      )}
      {busy && <p role="status">Uploading photo…</p>}
      {error && <p role="alert">{error}</p>}
      <small>
        Removing a selection does not delete your stored photo or older exports.
      </small>
    </section>
  )
}

export default ProductPhoto
