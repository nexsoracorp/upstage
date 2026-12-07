'use client'

import { useEffect, useState, type ReactNode } from 'react'

export interface User {
  id: string
  email: string
  locale?: string
}
export class RequestError extends Error {
  constructor(
    message: string,
    public code: string,
    public status: number,
  ) {
    super(message)
  }
}
export async function request<T>(url: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers:
        body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error(
      'We could not connect. Check your connection, then refresh before trying again.',
    )
  }
  const data = await response.json().catch(() => null)
  if (!response.ok)
    throw new RequestError(
      typeof data?.error === 'string'
        ? data.error
        : 'This action is unavailable right now. Please try again.',
      data?.code || 'REQUEST_FAILED',
      response.status,
    )
  return data as T
}
export function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Something went wrong. Please try again.'
}
export function Notice({
  error,
  children,
}: {
  error?: boolean
  children: ReactNode
}) {
  return (
    <div
      className={`notice${error ? ' error' : ''}`}
      role={error ? 'alert' : 'status'}
    >
      {children}
    </div>
  )
}
export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}
export function useSession() {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    request<{ user: User | null }>('/api/session')
      .then((data) => {
        if (alive) setUser(data.user)
      })
      .catch((e) => {
        if (alive) setError(message(e))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])
  return { user, loading, error }
}
export function money(cents: number | null | undefined) {
  return cents == null
    ? 'Unknown'
    : new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
      }).format(cents / 100)
}
export async function download(url: string, fallback: string) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(
      data?.error ||
        'Your download is not available. Refresh the page and try again.',
    )
  }
  const blob = await response.blob(),
    href = URL.createObjectURL(blob),
    anchor = document.createElement('a')
  anchor.href = href
  anchor.download =
    response.headers
      .get('content-disposition')
      ?.match(/filename="([^"]+)"/)?.[1] || fallback
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(href), 1000)
}
