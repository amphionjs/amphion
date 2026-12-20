import { Application, Container } from '@amphion/core'
import { afterEach, describe, expect, it } from 'vitest'
import { Password, PasswordStatus } from '../src/index.ts'

afterEach(() => Container.setInstance(undefined))

describe('password status messages', () => {
  it("are Laravel's English, or the translator's when one is bound", () => {
    expect(Password.message(PasswordStatus.RESET_LINK_SENT)).toBe(
      'We have emailed your password reset link.',
    )
    const app = Application.configure({ basePath: process.cwd() }).create()
    app.instance(Symbol.for('amphion.translation.translator'), {
      translate: (key: string) =>
        key === 'passwords.sent' ? 'Wir haben dir den Link geschickt.' : undefined,
    })
    expect(Password.message(PasswordStatus.RESET_LINK_SENT)).toBe(
      'Wir haben dir den Link geschickt.',
    )
    expect(Password.message(PasswordStatus.INVALID_TOKEN)).toBe(
      'This password reset token is invalid.',
    )
  })
})
