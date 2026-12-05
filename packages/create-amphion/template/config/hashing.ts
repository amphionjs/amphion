import { defineHashingConfig } from '@amphion/hash'

// How passwords are hashed. Hash.make() uses `driver`; Hash.check() also accepts hashes made by
// the other drivers (such as bcrypt hashes from a Laravel app), and logins rehash them.
export default defineHashingConfig({
  driver: 'argon2id',

  // argon2id costs: memory in KiB, iterations and threads.
  argon: {
    memory: 65536,
    time: 4,
    threads: 1,
  },

  bcrypt: {
    rounds: 12,
  },
})
