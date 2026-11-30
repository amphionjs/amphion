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
  }
}
