import { open } from 'node:fs/promises'
import { UploadedFile } from '@amphion/http'
import { type FieldMeta, INVALID, type Run, Schema } from './base.ts'

/** Image size limits for {@link FileSchema.dimensions}, in pixels; `ratio` is width / height. */
export interface DimensionRules {
  width?: number
  height?: number
  minWidth?: number
  maxWidth?: number
  minHeight?: number
  maxHeight?: number
  ratio?: number
}

/** The types Amphion recognises by their first bytes, with their usual extensions. */
const SNIFFED: Readonly<Record<string, readonly string[]>> = {
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/gif': ['gif'],
  'image/webp': ['webp'],
  'image/bmp': ['bmp'],
  'image/avif': ['avif'],
  'image/heic': ['heic'],
  'application/pdf': ['pdf'],
  'application/zip': ['zip'],
  'application/gzip': ['gz'],
  'video/mp4': ['mp4'],
}

/** What Laravel's `image` rule accepts, without SVG (it can carry scripts). */
const IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/avif',
])

async function head(path: string, bytes: number): Promise<Buffer> {
  const handle = await open(path, 'r')
  try {
    const buffer = Buffer.alloc(bytes)
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

function startsWith(buffer: Buffer, bytes: readonly number[], offset = 0): boolean {
  return bytes.every((byte, index) => buffer[offset + index] === byte)
}

function ascii(buffer: Buffer, start: number, end: number): string {
  return buffer.subarray(start, end).toString('latin1')
}

/** The file type from its first bytes, or undefined when it is not one Amphion recognises. */
export function sniff(buffer: Buffer): string | undefined {
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (ascii(buffer, 0, 6) === 'GIF87a' || ascii(buffer, 0, 6) === 'GIF89a') return 'image/gif'
  if (ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 12) === 'WEBP') return 'image/webp'
  if (ascii(buffer, 0, 2) === 'BM' && buffer.length >= 26) return 'image/bmp'
  if (ascii(buffer, 0, 5) === '%PDF-') return 'application/pdf'
  if (startsWith(buffer, [0x50, 0x4b, 0x03, 0x04])) return 'application/zip'
  if (startsWith(buffer, [0x1f, 0x8b])) return 'application/gzip'
  if (ascii(buffer, 4, 8) === 'ftyp') {
    const brand = ascii(buffer, 8, 12)
    if (brand === 'avif' || brand === 'avis') return 'image/avif'
    if (brand === 'heic' || brand === 'heix' || brand === 'mif1') return 'image/heic'
    return 'video/mp4'
  }
  return undefined
}

/** Width and height of a PNG, GIF, BMP, WebP or JPEG image, from its first bytes. */
export function imageSize(buffer: Buffer): { width: number; height: number } | undefined {
  const type = sniff(buffer)
  try {
    if (type === 'image/png')
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
    if (type === 'image/gif')
      return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) }
    if (type === 'image/bmp') {
      return { width: Math.abs(buffer.readInt32LE(18)), height: Math.abs(buffer.readInt32LE(22)) }
    }
    if (type === 'image/webp') return webpSize(buffer)
    if (type === 'image/jpeg') return jpegSize(buffer)
  } catch {
    // A truncated header: no size.
  }
  return undefined
}

function webpSize(buffer: Buffer): { width: number; height: number } | undefined {
  const chunk = ascii(buffer, 12, 16)
  if (chunk === 'VP8 ') {
    return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff }
  }
  if (chunk === 'VP8L') {
    const [b0 = 0, b1 = 0, b2 = 0, b3 = 0] = buffer.subarray(21, 25)
    return {
      width: 1 + (((b1 & 0x3f) << 8) | b0),
      height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
    }
  }
  if (chunk === 'VP8X') {
    return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) }
  }
  return undefined
}

function jpegSize(buffer: Buffer): { width: number; height: number } | undefined {
  let offset = 2
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) return undefined
    const marker = buffer[offset + 1] ?? 0
    // Start-of-frame markers hold the size; C4 (DHT), C8 (JPG) and CC (DAC) do not.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) }
    }
    offset += 2 + buffer.readUInt16BE(offset + 2)
  }
  return undefined
}

/**
 * The file's type: the one its bytes show, or the client's for types Amphion cannot recognise
 * by their bytes (text, CSV, JSON). A file that claims a recognisable type but does not have
 * its bytes (an HTML page named `photo.png`) gets none.
 */
async function detectType(file: UploadedFile): Promise<string | undefined> {
  const detected = sniff(await head(file.path, 64))
  if (detected !== undefined) return detected
  // Compare the client's type without case or parameters: `Image/PNG; x=1` is `image/png`.
  const claimed = (file.type.split(';')[0] ?? '').trim().toLowerCase()
  return claimed === '' || Object.hasOwn(SNIFFED, claimed) ? undefined : claimed
}

function extensionsOf(type: string | undefined, file: UploadedFile): readonly string[] {
  if (type === undefined) return []
  return (
    SNIFFED[type] ?? (file.guessExtension() === undefined ? [] : [file.guessExtension() as string])
  )
}

function typeMatches(type: string, pattern: string): boolean {
  const wanted = pattern.toLowerCase()
  return wanted.endsWith('/*') ? type.startsWith(wanted.slice(0, -1)) : type === wanted
}

/**
 * An uploaded file (`v.file()`, Laravel's `file`): an {@link UploadedFile} from a
 * `multipart/form-data` request. Sizes are in kilobytes, as in Laravel. The type rules read
 * the file's first bytes instead of trusting the type the client sent.
 */
export class FileSchema<O = UploadedFile, P extends boolean = false> extends Schema<O, P> {
  declare readonly '~kind': 'file'
  protected readonly typeRule: string = 'file'

  protected override get sizeKind(): string {
    return 'file'
  }

  protected coerce(value: unknown, _meta: FieldMeta, _run: Run): unknown {
    return value instanceof UploadedFile ? value : INVALID
  }

  /** At least `min` kilobytes. */
  min(min: number): this {
    return this.sizeCheck('min', (file: UploadedFile) => file.size / 1024 >= min, { min })
  }

  /** At most `max` kilobytes. */
  max(max: number): this {
    return this.sizeCheck('max', (file: UploadedFile) => file.size / 1024 <= max, { max })
  }

  /** Between `min` and `max` kilobytes. */
  between(min: number, max: number): this {
    return this.sizeCheck(
      'between',
      (file: UploadedFile) => file.size / 1024 >= min && file.size / 1024 <= max,
      { min, max },
    )
  }

  /** Exactly `size` kilobytes. */
  size(size: number): this {
    return this.sizeCheck('size', (file: UploadedFile) => Math.round(file.size / 1024) === size, {
      size,
    })
  }

  /** One of the file types, by extension (`mimes('jpg', 'png', 'pdf')`), read from its bytes. */
  mimes(...extensions: string[]): this {
    const wanted = extensions.map((extension) => extension.toLowerCase())
    return this['~step']({
      type: 'async',
      rule: 'mimes',
      params: { values: wanted },
      test: async (file: UploadedFile) =>
        extensionsOf(await detectType(file), file).some((extension) => wanted.includes(extension)),
    })
  }

  /** One of the MIME types (`mimetypes('image/*', 'application/pdf')`), read from its bytes. */
  mimetypes(...types: string[]): this {
    return this['~step']({
      type: 'async',
      rule: 'mimetypes',
      params: { values: types },
      test: async (file: UploadedFile) => {
        const type = await detectType(file)
        return type !== undefined && types.some((pattern) => typeMatches(type, pattern))
      },
    })
  }

  /** The client's file name ends with one of the extensions. Combine it with `mimes()`. */
  extensions(...extensions: string[]): this {
    const wanted = extensions.map((extension) => extension.toLowerCase())
    return this.check(
      'extensions',
      (file) => wanted.includes((file as UploadedFile).clientExtension()),
      { values: wanted },
    )
  }

  /** An image: JPEG, PNG, GIF, WebP, BMP or AVIF, read from its bytes. SVG is refused. */
  image(): this {
    return this['~step']({
      type: 'async',
      rule: 'image',
      test: async (file: UploadedFile) => IMAGE_TYPES.has((await detectType(file)) ?? ''),
    })
  }

  /** Image size limits in pixels (Laravel's `dimensions`). */
  dimensions(rules: DimensionRules): this {
    return this['~step']({
      type: 'async',
      rule: 'dimensions',
      test: async (file: UploadedFile) => {
        const size = imageSize(await head(file.path, 256 * 1024))
        if (size === undefined) return false
        const { width, height } = size
        if (rules.width !== undefined && width !== rules.width) return false
        if (rules.height !== undefined && height !== rules.height) return false
        if (rules.minWidth !== undefined && width < rules.minWidth) return false
        if (rules.maxWidth !== undefined && width > rules.maxWidth) return false
        if (rules.minHeight !== undefined && height < rules.minHeight) return false
        if (rules.maxHeight !== undefined && height > rules.maxHeight) return false
        if (rules.ratio !== undefined && Math.abs(width / height - rules.ratio) > 1 / 1000) {
          return false
        }
        return true
      },
    })
  }
}
