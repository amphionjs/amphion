import { tmpdir } from 'node:os'
import { parseDuration } from '@amphion/core'
import { parseBytes } from './support/bytes.ts'
import type { TrustProxy } from './support/proxy.ts'

/** A size in bytes, or a string such as `'1mb'`. */
export type Size = number | string

/** A duration in milliseconds, or a string such as `'30s'`. */
export type Duration = number | string

/**
 * The `config/http.ts` file. Every key is optional; the defaults are safe for most apps.
 *
 * ```ts
 * // config/http.ts
 * import { defineHttpConfig } from '@amphion/http'
 *
 * export default defineHttpConfig({
 *   trustProxy: 'loopback',
 *   body: { json: { limit: '2mb' } },
 * })
 * ```
 */
export interface HttpConfig {
  /** Which proxies to trust for `X-Forwarded-*` headers. Default: none. */
  trustProxy?: TrustProxy
  /** How long a client may take to send the request headers. Default: `'30s'`. */
  headersTimeout?: Duration
  /** How long a client may take to send the whole request. Default: `'2m'`. */
  requestTimeout?: Duration
  /**
   * How long an idle keep-alive connection stays open. Default: `'5s'`. Behind a load balancer,
   * set it above the balancer's idle timeout.
   */
  keepAliveTimeout?: Duration
  /** The largest request header block accepted. Default: `'16kb'`. */
  maxHeaderSize?: Size
  /** Request body limits. */
  body?: {
    json?: { limit?: Size }
    form?: { limit?: Size; depth?: number; arrayLimit?: number; parameterLimit?: number }
    text?: { limit?: Size }
    multipart?: {
      /** All parts together. Default: `'20mb'`. */
      limit?: Size
      /** One file. Default: `'10mb'`. */
      maxFileSize?: Size
      /** Default: 20. */
      maxFiles?: number
      /** Default: 1000. */
      maxFields?: number
      /** One non-file field. Default: `'1mb'`. */
      maxFieldSize?: Size
      /** Where uploads are written until the request ends. Default: the OS temp folder. */
      tmpDir?: string
    }
  }
  /** How query and body input is cleaned up, like Laravel's default middleware. */
  input?: InputConfig
  /** Defaults for cookies the app sets. */
  cookies?: CookieDefaults
  /** Security headers added to every response. `false` leaves one out. */
  headers?: SecurityHeadersConfig
  /**
   * The folder `ServeStaticFiles` serves, relative to the app's root (default `public`), and the
   * URL folders whose files are cached for a year (default `['/build/']`, Vite's hashed output).
   * `false` serves no files (a web server or CDN in front does it).
   */
  static?: { root?: string; immutable?: readonly string[] } | false
  /** Where `RateLimiter` and the `throttle` middleware count attempts. */
  rateLimiter?: {
    /**
     * `memory` (this process only; the default) or `database` (shared by every process; needs
     * `@amphion/database` and `node lyre.ts make:rate-limit-table`).
     */
    store?: 'memory' | 'database' | (string & {})
  }
}

/**
 * Input clean-up, like Laravel's `TrimStrings` and `ConvertEmptyStringsToNull` middleware, applied
 * to the query string and to JSON, form and multipart bodies (never to the raw content).
 */
export interface InputConfig {
  /** Trims whitespace from every string. Default: `true`. */
  trimStrings?: boolean
  /** Turns empty strings into `null`, so validation sees them as missing. Default: `true`. */
  convertEmptyStringsToNull?: boolean
  /**
   * Fields that are never trimmed, by name or dot path. Default: `password`,
   * `password_confirmation` and `current_password`, as in Laravel.
   */
  dontTrim?: readonly string[]
}

/** Defaults for `response.cookie()`. Each cookie can override them. */
export interface CookieDefaults {
  /** Default: `'/'`. */
  path?: string
  /** Default: none (the cookie belongs to the exact host). */
  domain?: string
  /** Default: on in production and on HTTPS requests. */
  secure?: boolean
  /** Default: `true`, so scripts cannot read cookies. */
  httpOnly?: boolean
  /** Default: `'lax'`. `'none'` always sets `Secure`. */
  sameSite?: 'lax' | 'strict' | 'none'
}

/** The headers `SecurityHeaders` adds. A route can still set its own value. */
export interface SecurityHeadersConfig {
  /**
   * Default: `default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self';
   * object-src 'none'`.
   */
  contentSecurityPolicy?: string | false
  /** Sent only on HTTPS requests in production. Default: `max-age=31536000; includeSubDomains`. */
  strictTransportSecurity?: string | false
  /** `X-Frame-Options`. Default: `SAMEORIGIN`. */
  frameOptions?: string | false
  /** `X-Content-Type-Options`. Default: `nosniff`. */
  contentTypeOptions?: string | false
  /** Default: `strict-origin-when-cross-origin`. */
  referrerPolicy?: string | false
  /** `Cross-Origin-Opener-Policy`. Default: `same-origin`. */
  crossOriginOpenerPolicy?: string | false
  /**
   * `Cross-Origin-Resource-Policy`. Default: `same-origin`: other sites cannot embed the app's
   * responses (images, scripts) without CORS. Set `cross-origin` for public assets.
   */
  crossOriginResourcePolicy?: string | false
}

/** {@link HttpConfig} with every default filled in and every size and duration in numbers. */
export interface ResolvedHttpConfig {
  trustProxy: TrustProxy
  headersTimeout: number
  requestTimeout: number
  keepAliveTimeout: number
  maxHeaderSize: number
  body: {
    json: { limit: number }
    form: { limit: number; depth: number; arrayLimit: number; parameterLimit: number }
    text: { limit: number }
    multipart: {
      limit: number
      maxFileSize: number
      maxFiles: number
      maxFields: number
      maxFieldSize: number
      tmpDir: string
    }
  }
  input: {
    trimStrings: boolean
    convertEmptyStringsToNull: boolean
    dontTrim: readonly string[]
  }
  cookies: {
    path: string
    domain: string | undefined
    secure: boolean | undefined
    httpOnly: boolean
    sameSite: 'lax' | 'strict' | 'none'
  }
  headers: Required<SecurityHeadersConfig>
  static: { root: string; immutable: readonly string[] } | false
  rateLimiter: { store: string }
}

const SECURITY_HEADERS: Required<SecurityHeadersConfig> = {
  contentSecurityPolicy:
    "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; object-src 'none'",
  strictTransportSecurity: 'max-age=31536000; includeSubDomains',
  frameOptions: 'SAMEORIGIN',
  contentTypeOptions: 'nosniff',
  referrerPolicy: 'strict-origin-when-cross-origin',
  crossOriginOpenerPolicy: 'same-origin',
  crossOriginResourcePolicy: 'same-origin',
}

/** Types a `config/http.ts` file. */
export function defineHttpConfig(config: HttpConfig): HttpConfig {
  return config
}

/** Fills in the defaults. */
export function resolveHttpConfig(config: HttpConfig = {}): ResolvedHttpConfig {
  const body = config.body ?? {}
  return {
    trustProxy: config.trustProxy ?? false,
    headersTimeout: parseDuration(config.headersTimeout ?? '30s'),
    requestTimeout: parseDuration(config.requestTimeout ?? '2m'),
    keepAliveTimeout: parseDuration(config.keepAliveTimeout ?? '5s'),
    maxHeaderSize: parseBytes(config.maxHeaderSize ?? '16kb'),
    body: {
      json: { limit: parseBytes(body.json?.limit ?? '1mb') },
      form: {
        limit: parseBytes(body.form?.limit ?? '1mb'),
        depth: body.form?.depth ?? 5,
        arrayLimit: body.form?.arrayLimit ?? 100,
        parameterLimit: body.form?.parameterLimit ?? 1000,
      },
      text: { limit: parseBytes(body.text?.limit ?? '1mb') },
      multipart: {
        limit: parseBytes(body.multipart?.limit ?? '20mb'),
        maxFileSize: parseBytes(body.multipart?.maxFileSize ?? '10mb'),
        maxFiles: body.multipart?.maxFiles ?? 20,
        maxFields: body.multipart?.maxFields ?? 1000,
        maxFieldSize: parseBytes(body.multipart?.maxFieldSize ?? '1mb'),
        tmpDir: body.multipart?.tmpDir ?? tmpdir(),
      },
    },
    input: {
      trimStrings: config.input?.trimStrings ?? true,
      convertEmptyStringsToNull: config.input?.convertEmptyStringsToNull ?? true,
      dontTrim: config.input?.dontTrim ?? ['password', 'password_confirmation', 'current_password'],
    },
    cookies: {
      path: config.cookies?.path ?? '/',
      domain: config.cookies?.domain,
      secure: config.cookies?.secure,
      httpOnly: config.cookies?.httpOnly ?? true,
      sameSite: config.cookies?.sameSite ?? 'lax',
    },
    headers: { ...SECURITY_HEADERS, ...config.headers },
    static:
      config.static === false
        ? false
        : {
            root: config.static?.root ?? 'public',
            immutable: config.static?.immutable ?? ['/build/'],
          },
    rateLimiter: { store: config.rateLimiter?.store ?? 'memory' },
  }
}
