/**
 * @amphion/http: HTTP server, router, Request, Response, middleware pipeline and exception
 * handler, with Laravel's API on top of `node:http`.
 */

// Adds withRouting() and withMiddleware() to ApplicationBuilder.
export { HttpSetup, httpSetup, type RouteLoader, type RoutingOptions } from './bootstrap.ts'
export {
  type Duration,
  defineHttpConfig,
  type HttpConfig,
  type ResolvedHttpConfig,
  resolveHttpConfig,
  type Size,
} from './config.ts'
export { HttpContext, type RouteParams } from './context.ts'
export {
  DuplicateRouteException,
  HttpNotRegisteredException,
  InvalidRouteException,
  MiddlewareNotFoundException,
  MissingRouteParameterException,
  RouteNotDefinedException,
  RoutesCommittedException,
  UnsafeRedirectException,
} from './exceptions/errors.ts'
export { ExceptionHandler, statusOf } from './exceptions/handler.ts'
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
  UnsupportedMediaTypeException,
} from './exceptions/http-exception.ts'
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
export type { UploadedFiles } from './request/body-parser.ts'
export { Request } from './request/request.ts'
export { UploadedFile } from './request/uploaded-file.ts'
export { Redirector } from './response/redirector.ts'
export { contentDisposition, type HeaderValue, Response } from './response/response.ts'
export { Route, route, url } from './routing/helpers.ts'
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
  type RouteRegistry,
  type RouteUrlOptions,
  UrlGenerator,
} from './routing/url-generator.ts'
export { HttpKernel } from './server/kernel.ts'
export { HttpServer } from './server/server.ts'
export type { TrustProxy } from './support/proxy.ts'
