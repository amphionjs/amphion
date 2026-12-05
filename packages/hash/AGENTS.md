# @amphion/hash: rules for agents

Password hashing. The repository-wide rules in the root `AGENTS.md` apply; these add to them.

1. **Never implement a hash algorithm.** argon2 comes from the `argon2` package, bcrypt from bcryptjs, scrypt from `node:crypto`. This package only formats and parses hash strings (`phc.ts`) and picks the driver.
2. **`check()` never throws for a bad hash and never matches plain text.** An empty, damaged or unknown hash returns `false`. Each driver's `owns()` decides by prefix, and `HashManager.check()` uses the driver that owns the hash. Keep the fixtures made by PHP (`test/hash.test.ts`) passing: they prove Laravel's hashes verify.
3. **Bound the cost of a stored hash.** A hash's parameters come from the database, so a driver refuses parameters that would take minutes or gigabytes (see `withinLimits()` in the scrypt driver) instead of running them.
4. **bcrypt refuses more than 72 bytes** in `make()` and fails such values in `check()`, so a longer password can never match the hash of its first 72 bytes.
5. **Defaults are Laravel's** (argon2id m=65536, t=4, p=1; bcrypt 12 rounds). Tests use cheap costs through the config, never by changing the defaults.
