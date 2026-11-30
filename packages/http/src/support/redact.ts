/** Key names that hold secrets: never log or display their values. */
export const SECRET_KEY: RegExp =
  /key|secret|password|passwd|token|auth|cookie|session|credential|signature/i

/** A copy of a flat record with the values of secret-looking keys replaced by `[redacted]`. */
export function redact<T>(record: Record<string, T>): Record<string, T | string> {
  const result: Record<string, T | string> = {}
  for (const [key, value] of Object.entries(record)) {
    result[key] = SECRET_KEY.test(key) ? '[redacted]' : value
  }
  return result
}
