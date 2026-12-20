import type { InputHTMLAttributes } from 'react'

/** A labelled input with its first validation error. */
export default function Field({
  label,
  error,
  ...input
}: { label: string; error?: string | undefined } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label>
      {label}
      <input type="text" required aria-invalid={error ? true : undefined} {...input} />
      {error ? <span className="error">{error}</span> : null}
    </label>
  )
}
