import { type Application, parseDuration } from '@amphion/core'
import { DatabaseManager } from '@amphion/database'
import type { CookieOptions, HttpContext } from '@amphion/http'
import type { SessionConfig } from './config.ts'
import { UnknownSessionDriverException } from './errors.ts'
import { CookieSessionHandler } from './handlers/cookie.ts'
import { DatabaseSessionHandler } from './handlers/database.ts'
import type { SessionHandler } from './handlers/handler.ts'
import { MemorySessionHandler } from './handlers/memory.ts'
import { Session } from './session.ts'

/** `config/session.ts` with every default filled in. */
export interface ResolvedSessionConfig {
  driver: string
  /** Milliseconds. */
  lifetime: number
  expireOnClose: boolean
  cookie: string
  path: string
  domain: string | undefined
  secure: boolean | undefined
  httpOnly: boolean
  sameSite: 'lax' | 'strict' | 'none'
  partitioned: boolean
  connection: string | undefined
  table: string
  lottery: readonly [number, number]
}

/** Builds a handler for one request (`ctx` is `undefined` outside a request). */
export type SessionHandlerFactory = (
  ctx: HttpContext | undefined,
  manager: SessionManager,
) => SessionHandler

/** Fills in the defaults of `config/session.ts`. */
export function resolveSessionConfig(config: SessionConfig = {}): ResolvedSessionConfig {
  return {
    driver: config.driver ?? 'cookie',
    lifetime: parseDuration(config.lifetime ?? '120m'),
    expireOnClose: config.expireOnClose ?? false,
    cookie: config.cookie ?? 'amphion_session',
    path: config.path ?? '/',
    domain: config.domain,
    secure: config.secure,
    httpOnly: config.httpOnly ?? true,
    sameSite: config.sameSite ?? 'lax',
    partitioned: config.partitioned ?? false,
    connection: config.connection,
    table: config.table ?? 'sessions',
    lottery: config.lottery ?? [2, 100],
  }
}

/**
 * Builds the session of each request with the configured driver, like Laravel's
 * `SessionManager`. Add a driver with {@link extend}.
 */
export class SessionManager {
  readonly config: ResolvedSessionConfig
  readonly #app: Application
  readonly #memory = new Map()
  readonly #factories = new Map<string, SessionHandlerFactory>([
    [
      'cookie',
      (ctx, manager) => {
        if (ctx === undefined) {
          throw new UnknownSessionDriverException(
            'The cookie session driver works only inside a request.',
          )
        }
        return new CookieSessionHandler(
          ctx,
          manager.config.cookie,
          manager.cookieOptions(),
          manager.config.lifetime,
        )
      },
    ],
    [
      'database',
      (ctx, manager) =>
        new DatabaseSessionHandler({
          connection: this.#app.make(DatabaseManager).connection(manager.config.connection),
          table: manager.config.table,
          lifetime: manager.config.lifetime,
          ...(ctx === undefined ? {} : { ctx }),
          userId: () => (ctx === undefined ? null : this.#userResolver?.(ctx)),
        }),
    ],
    ['memory', (_ctx, manager) => new MemorySessionHandler(manager.config.lifetime, this.#memory)],
  ])
  #userResolver: ((ctx: HttpContext) => unknown) | undefined

  constructor(app: Application, config: SessionConfig = {}) {
    this.#app = app
    this.config = resolveSessionConfig(config)
  }

  /** Adds a driver, like Laravel's `Session::extend()`. */
  extend(name: string, factory: SessionHandlerFactory): this {
    this.#factories.set(name, factory)
    return this
  }

  /** The handler of the configured driver, for one request. */
  handler(ctx?: HttpContext): SessionHandler {
    const factory = this.#factories.get(this.config.driver)
    if (factory === undefined) {
      throw new UnknownSessionDriverException(
        `There is no session driver named "${this.config.driver}".`,
      )
    }
    return factory(ctx, this)
  }

  /** A session for a request, with the id from its session cookie (or a new one). */
  build(ctx?: HttpContext): Session {
    const id = ctx?.request.cookie<unknown>(this.config.cookie)
    return new Session(this.config.cookie, this.handler(ctx), id)
  }

  /**
   * Sets how the `database` driver finds the id of the logged-in user, for its `user_id`
   * column. `@amphion/auth` calls it.
   */
  resolveUserIdUsing(resolver: (ctx: HttpContext) => unknown): this {
    this.#userResolver = resolver
    return this
  }

  /** The options of the session cookie (and of the `cookie` driver's data cookie). */
  cookieOptions(): CookieOptions {
    const config = this.config
    const options: CookieOptions = {
      path: config.path,
      httpOnly: config.httpOnly,
      sameSite: config.sameSite,
    }
    if (!config.expireOnClose) options.maxAge = config.lifetime
    if (config.domain !== undefined) options.domain = config.domain
    if (config.secure !== undefined) options.secure = config.secure
    if (config.partitioned) options.partitioned = true
    return options
  }

  /** Removes expired sessions on some requests, as the lottery says. */
  async collectGarbage(handler: SessionHandler): Promise<void> {
    const [chances, outOf] = this.config.lottery
    if (Math.random() * outOf < chances) await handler.gc(this.config.lifetime)
  }
}
