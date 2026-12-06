# @amphion/encryption

AES-256-GCM encrypter and signed values (HMAC message verifier) with key rotation, keyed from `APP_KEY`.

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

> **Status: pre-alpha (v0.3).** Released since v0.1; unchanged in v0.3 (sessions, cookies and two-factor secrets use it).

```ts
import { Encrypter, MessageVerifier } from '@amphion/encryption'

const payload = encrypter.encrypt({ userId: 1 }, { purpose: 'remember', expiresIn: '30d' })
encrypter.decrypt(payload, { purpose: 'remember' }) // { userId: 1 }

const token = verifier.sign({ userId: 1 }, { purpose: 'unsubscribe' })
verifier.unsign(token, { purpose: 'unsubscribe' }) // { userId: 1 }, or null
```

See the [encryption guide](https://github.com/amphionjs/amphion/blob/master/docs/guide/encryption.md).

## License

MIT
