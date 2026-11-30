// @amphion/encryption on a cookie-sized value. Phase 2 encrypts every cookie by default, so this
// cost is paid on each request that reads or writes one.
import { Encrypter, generateKey, MessageVerifier } from '@amphion/encryption'
import { bench, do_not_optimize, group, summary } from 'mitata'

const key = generateKey()
const encrypter = new Encrypter({ key })
const rotated = new Encrypter({ key: generateKey(), previousKeys: [key] })
const verifier = new MessageVerifier({ key })

const value = { userId: 42, remember: true, csrf: 'Zq3s9yJ2bWlPqf0kTn1xRw' }
const payload = encrypter.encrypt(value, { purpose: 'session' })
const signed = verifier.sign(value, { purpose: 'session' })

group('encryption (cookie-sized value)', () => {
  summary(() => {
    bench('encrypt', () => do_not_optimize(encrypter.encrypt(value, { purpose: 'session' })))
    bench('decrypt', () => do_not_optimize(encrypter.decrypt(payload, { purpose: 'session' })))
    bench('decrypt with the previous key (after a rotation)', () =>
      do_not_optimize(rotated.decrypt(payload, { purpose: 'session' })),
    )
    bench('sign', () => do_not_optimize(verifier.sign(value, { purpose: 'session' })))
    bench('unsign', () => do_not_optimize(verifier.unsign(signed, { purpose: 'session' })))
  })
})
