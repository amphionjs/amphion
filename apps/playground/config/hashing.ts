import { defineHashingConfig } from '@amphion/hash'

// How passwords are hashed. Hash.make() uses `driver`; Hash.check() also accepts hashes from the
// other drivers (such as bcrypt hashes from a Laravel app), and Hash.needsRehash() spots them.
export default defineHashingConfig({
  driver: 'argon2id',

  // argon2id costs: memory in KiB, iterations and threads. Raise them as servers get faster.
  argon: {
    memory: 65536,
    time: 4,
    threads: 1,
  },

  bcrypt: {
    rounds: 12,
  },
})
