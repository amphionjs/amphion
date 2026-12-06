/// <reference lib="esnext.temporal" preserve="true" />

// Temporal is built into Node 26. On Node 24 the polyfill provides it, loaded only when the
// global is missing (the same loader as @amphion/orm's).
if (globalThis.Temporal === undefined) {
  const { Temporal } = await import('temporal-polyfill')
  Object.defineProperty(globalThis, 'Temporal', {
    value: Temporal,
    writable: true,
    configurable: true,
  })
}

/** The `Symbol.toStringTag` of a Temporal value (`Temporal.PlainDate`), native or polyfilled. */
export function temporalTag(value: unknown): string | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const name = (value as { [Symbol.toStringTag]?: unknown })[Symbol.toStringTag]
  return typeof name === 'string' ? name : undefined
}
