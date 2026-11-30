const UNITS: Readonly<Record<string, number>> = {
  b: 1,
  kb: 1024,
  mb: 1024 ** 2,
  gb: 1024 ** 3,
}

/**
 * Turns a size into bytes: a number is already bytes, a string is `<number><unit>` with the units
 * `b`, `kb`, `mb` and `gb` (powers of 1024): `'512kb'`, `'1mb'`, `'1.5gb'`.
 */
export function parseBytes(input: string | number): number {
  if (typeof input === 'number') {
    if (Number.isFinite(input) && input >= 0) return Math.floor(input)
    throw new TypeError(`${input} is not a valid size.`)
  }
  const match = /^\s*(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)\s*$/i.exec(input)
  if (!match) {
    throw new TypeError(`"${input}" is not a valid size. Use bytes or a string such as '1mb'.`)
  }
  return Math.floor(Number(match[1]) * (UNITS[(match[2] as string).toLowerCase()] as number))
}
