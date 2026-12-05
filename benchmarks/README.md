# Benchmarks

Catch performance regressions in the container, router and ORM early, while they are cheap to fix. Benchmarks are not run in CI because shared runners are too noisy; run them locally before and after a change that touches a hot path.

| Command | What it runs |
| --- | --- |
| `pnpm bench` | Every micro-benchmark in `micro/*.bench.ts` (mitata) |
| `pnpm bench token-lookup` | Only the micro-benchmarks whose file name contains `token-lookup` |
| `pnpm bench:http` | `GET /hello` on Amphion (default stack and minimal), AdonisJS (bare, and with `@adonisjs/shield`'s headers), Fastify and bare `node:http`, each in its own process, with a table of requests per second and latency. Options: `--duration`, `--connections`, `--warmup`, `--only amphion,adonisjs` |
| `pnpm bench:http:baseline` | The first baseline from Phase 0: a raw `node:http` server and autocannon in one process |

To add a micro-benchmark, create `micro/<topic>.bench.ts` and register cases with mitata's `bench()`, `group()` and `summary()`. The runner picks it up automatically.

The HTTP comparison's servers live in `http/servers/`. AdonisJS (`@adonisjs/http-server` and its peers) and Fastify are devDependencies of this private package only; they never reach users. "Amphion (minimal)" removes the two global middleware that are on by default (CORS and security headers). Most of the difference from the default stack is the extra header bytes on every response.
