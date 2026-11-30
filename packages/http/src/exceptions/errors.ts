import { Exception } from '@amphion/core'

// Errors in how the app uses @amphion/http. They point at a bug in the app, so they are 500s
// and their messages are never shown to clients in production.

/** A route definition is invalid, such as an optional parameter in the middle of a path. */
export class InvalidRouteException extends Exception {
  static override code: string | undefined = 'E_INVALID_ROUTE'
}

/** Two routes share a method and path, or two routes share a name. */
export class DuplicateRouteException extends Exception {
  static override code: string | undefined = 'E_DUPLICATE_ROUTE'
}

/** A route was added after the router started serving requests. */
export class RoutesCommittedException extends Exception {
  static override code: string | undefined = 'E_ROUTES_COMMITTED'
  static override help: string | undefined =
    'Define routes in the route files passed to withRouting(), or in a provider boot() method.'
}

/** `route('name')` was called with a name no route has. */
export class RouteNotDefinedException extends Exception {
  static override code: string | undefined = 'E_ROUTE_NOT_DEFINED'
  static override help: string | undefined =
    'Check the name, and that the route has .name(...) or is inside a group with a name prefix.'
}

/** `route('name', params)` is missing a required parameter. */
export class MissingRouteParameterException extends Exception {
  static override code: string | undefined = 'E_MISSING_ROUTE_PARAMETER'
}

/** A middleware name is neither an alias nor a group. */
export class MiddlewareNotFoundException extends Exception {
  static override code: string | undefined = 'E_MIDDLEWARE_NOT_FOUND'
  static override help: string | undefined =
    'Register it with middleware.alias({ name: Middleware }) in withMiddleware() (bootstrap/app.ts).'
}

/** `redirect().to()` was given a URL on another host. */
export class UnsafeRedirectException extends Exception {
  static override code: string | undefined = 'E_UNSAFE_REDIRECT'
  static override help: string | undefined =
    'Use response.redirect().away(url) when sending users to another site on purpose.'
}

/** The HTTP layer is used, but `HttpServiceProvider` is not registered. */
export class HttpNotRegisteredException extends Exception {
  static override code: string | undefined = 'E_HTTP_NOT_REGISTERED'
  static override help: string | undefined =
    'Add HttpServiceProvider from @amphion/http to bootstrap/providers.ts.'
}

/** Encrypted cookies or signed URLs are used, but `EncryptionServiceProvider` is not registered. */
export class EncryptionNotRegisteredException extends Exception {
  static override code: string | undefined = 'E_ENCRYPTION_NOT_REGISTERED'
  static override help: string | undefined =
    'Add EncryptionServiceProvider from @amphion/encryption to bootstrap/providers.ts.'
}

/** A cookie is larger than browsers accept (4 KB with its attributes). */
export class CookieTooLargeException extends Exception {
  static override code: string | undefined = 'E_COOKIE_TOO_LARGE'
  static override help: string | undefined =
    'Store less in the cookie, or keep the data on the server and put only an id in the cookie.'
}

/** A signed URL is invalid or has expired (403). */
export class InvalidSignatureException extends Exception {
  static override status = 403
  static override code: string | undefined = 'E_INVALID_SIGNATURE'
}

/** `config/cors.ts` is invalid, such as `*` origins together with credentials. */
export class InvalidCorsConfigException extends Exception {
  static override code: string | undefined = 'E_INVALID_CORS_CONFIG'
}
