/**
 * @amphion/http: HTTP server, router, Request, Response, middleware pipeline and exception
 * handler, with Laravel's API on top of `node:http`.
 */

// Adds withRouting() and withMiddleware() to ApplicationBuilder.
export { HttpSetup, httpSetup, type RouteLoader, type RoutingOptions } from './bootstrap.ts'
export {
  type CookieDefaults,
  type Duration,
  defineHttpConfig,
  type HttpConfig,
  type ResolvedHttpConfig,
  resolveHttpConfig,
  type SecurityHeadersConfig,
  type Size,
} from './config.ts'
export { HttpContext, type RouteParams } from './context.ts'
export {
  CookieTooLargeException,
  DuplicateRouteException,
  EncryptionNotRegisteredException,
  HttpNotRegisteredException,
  InvalidCorsConfigException,
  InvalidRouteException,
  InvalidSignatureException,
  MiddlewareNotFoundException,
  MissingRouteParameterException,
  RouteNotDefinedException,
  RoutesCommittedException,
  UnsafeRedirectException,
} from './exceptions/errors.ts'
export {
  type ErrorClass,
  ExceptionHandler,
  Exceptions,
  formatError,
  type RenderCallback,
  type ReportCallback,
  statusOf,
} from './exceptions/handler.ts'
export {
  abort,
  abortIf,
  abortUnless,
  HttpException,
  type HttpExceptionOptions,
  InvalidBodyException,
  MethodNotAllowedHttpException,
  NotFoundHttpException,
  PayloadTooLargeException,
  ThrottleRequestsException,
  UnsupportedMediaTypeException,
} from './exceptions/http-exception.ts'
export {
  type CorsConfig,
  defineCorsConfig,
  HandleCors,
} from './middleware/builtin/handle-cors.ts'
export {
  type CspContributor,
  type CspSources,
  SecurityHeaders,
} from './middleware/builtin/security-headers.ts'
export { ServeStaticFiles } from './middleware/builtin/serve-static-files.ts'
export {
  MissingRateLimiterException,
  ThrottleRequests,
} from './middleware/builtin/throttle-requests.ts'
export { ValidateSignature } from './middleware/builtin/validate-signature.ts'
export {
  type GroupChanges,
  type MiddlewareClass,
  MiddlewareConfig,
  type MiddlewareEntry,
  type MiddlewareFunction,
  type MiddlewareHandler,
  type NextFn,
} from './middleware/middleware.ts'
export { HttpConfigToken, HttpServiceProvider } from './provider.ts'
export { Limit, type LimitResponse } from './rate-limiting/limit.ts'
export {
  type LimiterCallback,
  RateLimiter,
  RateLimiterService,
  type RateLimiterStoreFactory,
  rateLimiter,
  rateLimiterStoreKey,
  UnknownRateLimiterStoreException,
} from './rate-limiting/rate-limiter.ts'
export {
  MemoryRateLimiterStore,
  type RateLimiterStore,
  type RateLimitRecord,
} from './rate-limiting/store.ts'
export type { UploadedFiles } from './request/body-parser.ts'
export { Request } from './request/request.ts'
export { UploadedFile } from './request/uploaded-file.ts'
export { Redirector } from './response/redirector.ts'
export { isResponsable, type Responsable, respondWith } from './response/responsable.ts'
export {
  type CookieOptions,
  contentDisposition,
  type HeaderValue,
  Response,
} from './response/response.ts'
export { Route, route, url } from './routing/helpers.ts'
export {
  currentSession,
  PREVIOUS_URL_KEY,
  REQUEST_KEY,
  ROUTER_KEY,
  SESSION_KEY,
  type SessionAccess,
  sessionPreviousUrl,
  USER_RESOLVER_KEY,
  type UserResolver,
} from './routing/keys.ts'
export { FindMyWayMatcher, type Matcher, type RouteMatch } from './routing/matcher.ts'
export { PendingResource, type ResourceAction } from './routing/resource.ts'
export {
  type ActionName,
  type GroupAttributes,
  type InvokableController,
  Route as RouteDefinition,
  type RouteAction,
  type RouteDescription,
  type RouteHandler,
} from './routing/route.ts'
export {
  type BindableModel,
  type RouteBinder,
  RouteRegistrar,
  Router,
} from './routing/router.ts'
export {
  type RouteName,
  type RouteParameters,
  type RouteParametersFor,
  type RouteParameterValue,
  type RouteRegistry,
  type RouteUrlOptions,
  type SignatureCheckOptions,
  type SignedUrlOptions,
  type TypedRouteParameters,
  UrlGenerator,
} from './routing/url-generator.ts'
export { HttpKernel } from './server/kernel.ts'
export { HttpServer } from './server/server.ts'
export { cspNonce } from './support/csp.ts'
export { escapeHtml, html, raw, SafeHtml } from './support/html.ts'
export type { TrustProxy } from './support/proxy.ts'
