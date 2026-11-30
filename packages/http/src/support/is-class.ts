const cache = new WeakMap<object, boolean>()

/** True when the function is a class rather than a plain function (cached per function). */
export function isClass(value: unknown): value is abstract new (...args: never[]) => unknown {
  if (typeof value !== 'function') return false
  let known = cache.get(value)
  if (known === undefined) {
    known =
      value.prototype !== undefined && /^class[\s{]/.test(Function.prototype.toString.call(value))
    cache.set(value, known)
  }
  return known
}
