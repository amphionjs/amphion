import { isAbsolute } from 'node:path'
import type { CommandEntry } from '@amphion/cli'
import {
  type ConfigPath,
  NoRequestScopeException,
  ServiceProvider,
  type Token,
  token,
} from '@amphion/core'
import { Encrypter } from '@amphion/encryption'
import { httpSetup, type RoutingOptions } from './bootstrap.ts'
import { type HttpConfig, type ResolvedHttpConfig, resolveHttpConfig } from './config.ts'
import { HttpContext } from './context.ts'
import { ExceptionHandler, Exceptions } from './exceptions/handler.ts'
import { type CorsConfig, HandleCors } from './middleware/builtin/handle-cors.ts'
import { SecurityHeaders } from './middleware/builtin/security-headers.ts'
import { ServeStaticFiles } from './middleware/builtin/serve-static-files.ts'
import { RateLimiterService } from './rate-limiting/rate-limiter.ts'
import { Request } from './request/request.ts'
import { Response } from './response/response.ts'
import { ROUTER_KEY } from './routing/keys.ts'
import { Router } from './routing/router.ts'
import { UrlGenerator } from './routing/url-generator.ts'
import { HttpKernel } from './server/kernel.ts'
import { HttpServer } from './server/server.ts'

/** The resolved `config/http.ts` values. */
export const HttpConfigToken: Token<ResolvedHttpConfig> = token('HttpConfig')

/**
 * Registers the HTTP layer: the router, the URL generator, the kernel, the server and the
 * exception handler, plus `HttpContext`, `Request` and `Response` as request-scoped bindings.
 *
 * Once every provider has booted, it loads the route files from `withRouting()`, compiles the
 * router, and builds the encrypter, so a server with a missing `APP_KEY` fails before it listens.
 * Lyre commands skip that last check (`app.runningInConsole()`), so `key:generate` and
 * `route:list` work without a key.
 */
export class HttpServiceProvider extends ServiceProvider {
  /** The lyre commands this package adds. */
  commands: readonly CommandEntry[] = [
    () => import('./commands/route-list.ts'),
    () => import('./commands/route-types.ts'),
  ]

  register(): void {
    const app = this.app
    const setup = httpSetup(app)
    // The app's withMiddleware() runs after every provider registered (so it can change what
    // packages added) and before any boots (so boot() code sees the app's middleware).
    app.booting(() => setup.applyMiddleware())

    app.singleton(HttpConfigToken, () =>
      resolveHttpConfig(app.config.get('http' as ConfigPath) as HttpConfig),
    )
    app.singleton(Router, () => new Router(app, setup.middleware))
    app.alias(ROUTER_KEY, Router)
    app.singleton(UrlGenerator, () => new UrlGenerator(app.make(Router), app.config, app))
    app.singleton(
      HandleCors,
      () => new HandleCors(app.config.get('cors' as ConfigPath) as CorsConfig | undefined),
    )
    app.singleton(
      RateLimiterService,
      () => new RateLimiterService(app, app.make(HttpConfigToken).rateLimiter.store),
    )
    app.singleton(
      SecurityHeaders,
      () => new SecurityHeaders(app.make(HttpConfigToken).headers, app.isProduction()),
    )
    app.singleton(ServeStaticFiles, () => {
      const config = app.make(HttpConfigToken).static
      if (config === false) return new ServeStaticFiles(undefined)
      const root = isAbsolute(config.root) ? config.root : app.makePath(config.root)
      return new ServeStaticFiles(root, config.immutable)
    })
    if (!app.bound(ExceptionHandler)) app.singleton(ExceptionHandler)
    // Applies withExceptions() to whichever handler the app binds, the default or its own.
    app.resolving(ExceptionHandler, (handler) => {
      for (const configure of setup.exceptions) configure(new Exceptions(handler))
    })
    app.singleton(
      HttpKernel,
      () =>
        new HttpKernel(
          app,
          app.make(Router),
          setup.middleware,
          app.make(ExceptionHandler),
          app.make(HttpConfigToken),
        ),
    )
    app.singleton(
      HttpServer,
      () => new HttpServer(app, app.make(HttpKernel), app.make(HttpConfigToken)),
    )

    // The kernel puts these into each request scope; resolving them anywhere else is an error.
    const outside = (name: string) => (): never => {
      throw new NoRequestScopeException(`${name} is only available while a request is handled.`, {
        help: 'Inject it into controllers, middleware or form requests, not into singletons.',
      })
    }
    app.scoped(HttpContext, outside('HttpContext'))
    app.scoped(Request, outside('Request'))
    app.scoped(Response, outside('Response'))
  }

  boot(): void {
    const app = this.app
    app.booted(async () => {
      const router = app.make(Router)
      await loadRoutes(router, httpSetup(app).routing)
      router.commit()
      app.make(HttpKernel)
      // Built now so a bad config/cors.ts fails before the server listens.
      app.make(HandleCors)
      if (app.bound(Encrypter) && !app.runningInConsole()) app.make(Encrypter)
    })
  }
}

async function loadRoutes(router: Router, options: RoutingOptions): Promise<void> {
  if (options.health !== undefined) {
    router.get(options.health, ({ response }) => {
      response.header('cache-control', 'no-store').send('Application up')
    })
  }
  const { web, api } = options
  if (web) await router.group({ middleware: 'web' }, async () => web(router))
  if (api) {
    await router.group({ prefix: options.apiPrefix ?? '/api', middleware: 'api' }, async () =>
      api(router),
    )
  }
  await options.then?.(router)
}
