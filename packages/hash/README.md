# @amphion/hash

Password hashing, like Laravel's `Hash` facade: argon2id by default (the `argon2` package), bcrypt that verifies Laravel's `$2y$` hashes, and scrypt from `node:crypto`. Every hash is salted and records its algorithm and costs, and `needsRehash()` upgrades old hashes at the next login.

Part of [Amphion](https://github.com/amphionjs/amphion), a TypeScript-first Node.js framework with the developer experience of Laravel.

```ts
import { Hash } from '@amphion/hash'

const hashed = await Hash.make('secret-password')
await Hash.check('secret-password', hashed) // true
```

`argon2` is a native module: with pnpm or Bun, approve its install script once (`pnpm approve-builds`, or `allowBuilds: { argon2: true }` in `pnpm-workspace.yaml`).

Read the guide: [hashing](https://github.com/amphionjs/amphion/blob/master/docs/guide/hashing.md).

> **Status: alpha (v0.4).** First released in v0.3; unchanged in v0.4.

## License

MIT
