import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { MIMEType } from 'node:util'
import { Arr } from '@amphion/core'
import { Busboy, type BusboyFileStream } from '@fastify/busboy'
import qs from 'qs'
import secureJson from 'secure-json-parse'
import type { ResolvedHttpConfig } from '../config.ts'
import {
  InvalidBodyException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '../exceptions/http-exception.ts'
import { UploadedFile } from './uploaded-file.ts'

/** Uploaded files by field name. `photos[]` gives a list; `doc[cover]` nests. */
export type UploadedFiles = { [field: string]: UploadedFile | UploadedFile[] | UploadedFiles }

/** What the parser read from a request body. */
export interface ParsedBody {
  /** The parsed fields: an object for forms and JSON objects, any JSON value, or a string. */
  body: unknown
  files: UploadedFiles
  /** The raw text of a JSON or text body, for signature checks such as webhooks. */
  raw: string | undefined
}

type BodyConfig = ResolvedHttpConfig['body']

/**
 * How much more of an oversized body is read and thrown away before answering 413. A client
 * that sends a body slightly over the limit then reads the 413 instead of a reset connection;
 * anything larger gets the 413 with `Connection: close`.
 */
const DRAIN_LIMIT = 256 * 1024

const EMPTY: ParsedBody = Object.freeze({ body: {}, files: {}, raw: undefined }) as ParsedBody

/** The essence (`type/subtype`) and charset of a Content-Type header. */
export function contentType(
  header: string | undefined,
): { essence: string; charset: string | undefined } | undefined {
  if (!header) return undefined
  try {
    const type = new MIMEType(header)
    return { essence: type.essence, charset: type.params.get('charset')?.toLowerCase() }
  } catch {
    return undefined
  }
}

/** True when the request has a body to read. */
export function hasBody(request: IncomingMessage): boolean {
  const length = request.headers['content-length']
  return (
    request.headers['transfer-encoding'] !== undefined || (length !== undefined && length !== '0')
  )
}

/** True for the content types the body parser reads before routing (for `_method`). */
export function isForm(request: IncomingMessage): boolean {
  const essence = contentType(request.headers['content-type'])?.essence
  return essence === 'application/x-www-form-urlencoded' || essence === 'multipart/form-data'
}

/**
 * Reads and parses a request body: JSON, URL-encoded and multipart forms, and plain text. Other
 * content types are left unread for the app to stream. Every reader enforces a size limit, and
 * uploads are written to temporary files whose paths are pushed onto `tmpFiles`.
 */
export async function parseBody(
  request: IncomingMessage,
  config: BodyConfig,
  tmpFiles: string[],
): Promise<ParsedBody> {
  if (!hasBody(request)) return EMPTY
  const type = contentType(request.headers['content-type'])
  if (!type) return EMPTY

  const encoding = request.headers['content-encoding']
  if (encoding !== undefined && encoding.toLowerCase() !== 'identity') {
    throw new UnsupportedMediaTypeException(`Content-Encoding "${encoding}" is not supported.`)
  }

  const { essence, charset } = type
  if (essence === 'multipart/form-data') return parseMultipart(request, config, tmpFiles)

  const isJson = essence === 'application/json' || essence.endsWith('+json')
  const isUrlEncoded = essence === 'application/x-www-form-urlencoded'
  const isText = essence === 'text/plain'
  if (!isJson && !isUrlEncoded && !isText) return EMPTY
  if (charset !== undefined && charset !== 'utf-8' && charset !== 'utf8') {
    throw new UnsupportedMediaTypeException(`Charset "${charset}" is not supported. Use UTF-8.`)
  }

  if (isJson) {
    const raw = await readText(request, config.json.limit)
    if (raw.trim() === '') return { body: {}, files: {}, raw }
    try {
      const body: unknown = secureJson.parse(raw, null, {
        protoAction: 'error',
        constructorAction: 'error',
      })
      return { body, files: {}, raw }
    } catch {
      throw new InvalidBodyException('The JSON body is invalid.', 'E_INVALID_JSON')
    }
  }
  if (isUrlEncoded) {
    return {
      body: parseQuery(await readText(request, config.form.limit), config),
      files: {},
      raw: undefined,
    }
  }
  const raw = await readText(request, config.text.limit)
  return { body: raw, files: {}, raw }
}

/** Parses a query string or URL-encoded form into nested fields, within the form limits. */
export function parseQuery(text: string, config: BodyConfig): Record<string, unknown> {
  if (text === '') return {}
  try {
    return qs.parse(text, {
      depth: config.form.depth,
      arrayLimit: config.form.arrayLimit,
      parameterLimit: config.form.parameterLimit,
      allowPrototypes: false,
      strictDepth: true,
      throwOnLimitExceeded: true,
    }) as Record<string, unknown>
  } catch {
    throw new InvalidBodyException('The form has too many fields or is nested too deeply.')
  }
}

/**
 * Reads and discards the rest of a body, up to `max` bytes. Resolves `true` when the body ended
 * within that, `false` when it is larger (the stream is then left paused).
 */
function drain(request: IncomingMessage, max: number): Promise<boolean> {
  if (request.complete) return Promise.resolve(true)
  return new Promise((resolve) => {
    let size = 0
    const done = (ended: boolean): void => {
      request.off('data', onData)
      request.off('end', onEnd)
      request.off('error', onError)
      if (!ended) request.pause()
      resolve(ended)
    }
    const onData = (chunk: Buffer): void => {
      size += chunk.length
      if (size > max) done(false)
    }
    const onEnd = (): void => done(true)
    const onError = (): void => done(false)
    request.on('data', onData)
    request.on('end', onEnd)
    request.on('error', onError)
    request.resume()
  })
}

/** A 413 that keeps the connection open when the rest of the body could be drained. */
async function tooLarge(
  request: IncomingMessage,
  message?: string,
): Promise<PayloadTooLargeException> {
  const drained = await drain(request, DRAIN_LIMIT)
  return new PayloadTooLargeException(message, { close: !drained })
}

/** True when the declared length is over `limit`. Far over it, the body is not drained at all. */
function declaredTooLarge(request: IncomingMessage, limit: number): Promise<never> | undefined {
  const declared = Number(request.headers['content-length'])
  if (!(declared > limit)) return undefined
  if (declared > limit + DRAIN_LIMIT) return Promise.reject(new PayloadTooLargeException())
  return tooLarge(request).then((error) => Promise.reject(error))
}

/** Reads the whole body as UTF-8 text, failing with 413 once it passes `limit` bytes. */
function readText(request: IncomingMessage, limit: number): Promise<string> {
  const early = declaredTooLarge(request, limit)
  if (early) return early
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    const cleanup = (): void => {
      request.off('data', onData)
      request.off('end', onEnd)
      request.off('error', onError)
    }
    const onData = (chunk: Buffer): void => {
      size += chunk.length
      if (size > limit) {
        cleanup()
        void tooLarge(request).then(reject)
        return
      }
      chunks.push(chunk)
    }
    const onEnd = (): void => {
      cleanup()
      resolve(Buffer.concat(chunks).toString('utf8'))
    }
    const onError = (error: Error): void => {
      cleanup()
      reject(error)
    }
    request.on('data', onData)
    request.on('end', onEnd)
    request.on('error', onError)
  })
}

const UNSAFE_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor'])

function parseMultipart(
  request: IncomingMessage,
  config: BodyConfig,
  tmpFiles: string[],
): Promise<ParsedBody> {
  const limits = config.multipart
  const early = declaredTooLarge(request, limits.limit)
  if (early) return early

  return new Promise((resolve, reject) => {
    let busboy: ReturnType<typeof Busboy>
    try {
      busboy = Busboy({
        headers: request.headers as { 'content-type': string },
        limits: {
          fileSize: limits.maxFileSize,
          files: limits.maxFiles,
          fields: limits.maxFields,
          fieldSize: limits.maxFieldSize,
          parts: limits.maxFiles + limits.maxFields,
        },
      })
    } catch {
      reject(new InvalidBodyException('The multipart body is invalid.'))
      return
    }

    const fields = new URLSearchParams()
    // One entry per file, in body order: writes finish in any order, but `photos[]` must not.
    const writes: Promise<UploadedFile | undefined>[] = []
    let failed = false
    let received = 0

    const fail = (error: Error): void => {
      if (failed) return
      failed = true
      request.off('data', count)
      request.unpipe(busboy)
      // Ends any file streams in progress, so their temporary files close.
      busboy.destroy()
      if (error instanceof PayloadTooLargeException) {
        void tooLarge(request, error.message).then(reject)
      } else {
        void drain(request, DRAIN_LIMIT).then(() => reject(error))
      }
    }
    const count = (chunk: Buffer): void => {
      received += chunk.length
      if (received > limits.limit) fail(new PayloadTooLargeException())
    }

    busboy.on('field', (name, value, _nameTruncated, valueTruncated) => {
      if (valueTruncated) fail(new PayloadTooLargeException(`The field "${name}" is too large.`))
      else fields.append(name, value)
    })
    busboy.on(
      'file',
      (name: string, stream: BusboyFileStream, filename: string, _enc, mimeType) => {
        if (failed || !filename) {
          stream.resume()
          return
        }
        const tmpPath = join(limits.tmpDir, `amphion-upload-${randomUUID()}`)
        tmpFiles.push(tmpPath)
        stream.on('limit', () =>
          fail(new PayloadTooLargeException(`The file "${filename}" is too large.`)),
        )
        const write = createWriteStream(tmpPath, { flags: 'wx', mode: 0o600 })
        const written = pipeline(stream, write).then(() => {
          if (failed || stream.truncated) return undefined
          return new UploadedFile({
            fieldName: name,
            clientName: filename,
            type: mimeType,
            size: write.bytesWritten,
            tmpPath,
          })
        })
        // Handled here so a write cut short by fail() is not an unhandled rejection.
        written.catch(() => {})
        writes.push(written)
      },
    )
    const tooMany = (): void => fail(new PayloadTooLargeException('The form has too many parts.'))
    busboy.on('filesLimit', tooMany)
    busboy.on('fieldsLimit', tooMany)
    busboy.on('partsLimit', tooMany)
    busboy.on('error', () => fail(new InvalidBodyException('The multipart body is invalid.')))
    busboy.on('finish', () => {
      Promise.all(writes).then(
        (uploaded) => {
          if (failed) return
          try {
            const files: UploadedFiles = {}
            for (const file of uploaded) if (file) addFile(files, file.fieldName, file)
            resolve({ body: parseQuery(fields.toString(), config), files, raw: undefined })
          } catch (error) {
            fail(error as Error)
          }
        },
        (error: unknown) => fail(error instanceof Error ? error : new Error(String(error))),
      )
    })

    request.on('data', count)
    request.pipe(busboy)
  })
}

/** Puts a file at its field path: `photos[]` appends to a list, `doc[cover]` nests. */
function addFile(files: UploadedFiles, field: string, file: UploadedFile): void {
  const segments = field.replace(/\]/g, '').split('[')
  const list = segments.at(-1) === ''
  if (list) segments.pop()
  if (segments.some((segment) => segment === '' || UNSAFE_SEGMENTS.has(segment))) {
    throw new InvalidBodyException(`The file field "${field}" is not a valid name.`)
  }
  const path = segments.join('.')
  if (!list) {
    Arr.set(files as Record<string, unknown>, path, file)
    return
  }
  const existing = Arr.get(files, path)
  if (Array.isArray(existing)) existing.push(file)
  else Arr.set(files as Record<string, unknown>, path, [file])
}
