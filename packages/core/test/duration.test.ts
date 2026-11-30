import { describe, expect, it } from 'vitest'
import { InvalidDurationException, parseDuration } from '../src/index.ts'

describe('parseDuration', () => {
  it('returns numbers as milliseconds', () => {
    expect(parseDuration(0)).toBe(0)
    expect(parseDuration(250)).toBe(250)
  })

  it('parses each unit', () => {
    expect(parseDuration('500ms')).toBe(500)
    expect(parseDuration('30s')).toBe(30_000)
    expect(parseDuration('15m')).toBe(900_000)
    expect(parseDuration('2h')).toBe(7_200_000)
    expect(parseDuration('7d')).toBe(604_800_000)
    expect(parseDuration('1w')).toBe(604_800_000)
  })

  it('adds up several groups, with or without spaces', () => {
    expect(parseDuration('1h30m')).toBe(5_400_000)
    expect(parseDuration('1h 30m')).toBe(5_400_000)
    expect(parseDuration(' 1d 2h 3m 4s 5ms ')).toBe(93_784_005)
  })

  it.each(['', '   ', '7', 'd', '7 days', '1.5h', '-1h', '1h foo', '1y', '1H'])(
    'rejects %j with E_INVALID_DURATION',
    (input) => {
      expect(() => parseDuration(input)).toThrow(InvalidDurationException)
      try {
        parseDuration(input)
      } catch (error) {
        expect((error as InvalidDurationException).code).toBe('E_INVALID_DURATION')
        expect((error as InvalidDurationException).help).toContain("'7d'")
      }
    },
  )

  it('rejects negative, NaN and infinite numbers', () => {
    expect(() => parseDuration(-1)).toThrow(InvalidDurationException)
    expect(() => parseDuration(Number.NaN)).toThrow(InvalidDurationException)
    expect(() => parseDuration(Number.POSITIVE_INFINITY)).toThrow(InvalidDurationException)
  })

  it('rejects durations too large to be exact', () => {
    expect(() => parseDuration('99999999999999999999w')).toThrow(InvalidDurationException)
  })
})
