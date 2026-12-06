import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { UploadedFile } from '@amphion/http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type SchemaLike, ValidationException, v, validate } from '../src/index.ts'
import { imageSize, sniff } from '../src/schema/file.ts'

const dir = join(import.meta.dirname, '.tmp', `files-${process.pid}`)

function png(width: number, height: number): Buffer {
  const header = Buffer.alloc(24)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0)
  header.write('IHDR', 12, 'latin1')
  header.writeUInt32BE(width, 16)
  header.writeUInt32BE(height, 20)
  return header
}

function jpeg(width: number, height: number): Buffer {
  // SOI, an APP0 segment of 16 bytes, then SOF0 with the size.
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, ...Buffer.alloc(14)])
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0, 0, 0, 0, 0x03])
  sof.writeUInt16BE(height, 5)
  sof.writeUInt16BE(width, 7)
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.alloc(16)])
}

function webp(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(30)
  buffer.write('RIFF', 0, 'latin1')
  buffer.write('WEBP', 8, 'latin1')
  buffer.write('VP8X', 12, 'latin1')
  buffer.writeUIntLE(width - 1, 24, 3)
  buffer.writeUIntLE(height - 1, 27, 3)
  return buffer
}

let counter = 0
async function upload(
  content: Buffer | string,
  clientName: string,
  type: string,
): Promise<UploadedFile> {
  const tmpPath = join(dir, `upload-${counter++}`)
  await writeFile(tmpPath, content)
  return new UploadedFile({
    fieldName: 'file',
    clientName,
    type,
    size: Buffer.byteLength(content),
    tmpPath,
  })
}

async function message(schema: SchemaLike, file: unknown): Promise<string | undefined> {
  try {
    await validate(v.object({ file: schema }), { file })
    return undefined
  } catch (error) {
    if (error instanceof ValidationException) return error.errors.file?.[0]
    throw error
  }
}

beforeAll(() => mkdir(dir, { recursive: true }))
afterAll(() => rm(dir, { recursive: true, force: true }))

describe('file rules', () => {
  it('recognises files by their first bytes and reads image sizes', () => {
    expect(sniff(png(10, 20))).toBe('image/png')
    expect(imageSize(png(10, 20))).toEqual({ width: 10, height: 20 })
    expect(imageSize(jpeg(640, 480))).toEqual({ width: 640, height: 480 })
    expect(imageSize(webp(300, 200))).toEqual({ width: 300, height: 200 })
    expect(sniff(Buffer.from('%PDF-1.7'))).toBe('application/pdf')
    expect(sniff(Buffer.from('<html>'))).toBeUndefined()
  })

  it('requires an uploaded file', async () => {
    expect(await message(v.file(), 'photo.png')).toBe('The file field must be a file.')
    expect(await message(v.file(), await upload(png(1, 1), 'a.png', 'image/png'))).toBeUndefined()
  })

  it('checks sizes in kilobytes', async () => {
    const file = await upload(Buffer.alloc(3 * 1024), 'a.bin', 'application/octet-stream')
    expect(await message(v.file().max(2), file)).toBe(
      'The file field must not be greater than 2 kilobytes.',
    )
    expect(await message(v.file().min(2).max(4), file)).toBeUndefined()
  })

  it('trusts the bytes, not the type or name the client sent', async () => {
    const fake = await upload('<script>alert(1)</script>', 'photo.png', 'image/png')
    expect(await message(v.file().image(), fake)).toBe('The file field must be an image.')
    expect(await message(v.file().mimes('png'), fake)).toBe(
      'The file field must be a file of type: png.',
    )
    const real = await upload(jpeg(10, 10), 'photo.bin', 'application/octet-stream')
    expect(await message(v.file().image(), real)).toBeUndefined()
    expect(await message(v.file().mimes('jpg', 'png'), real)).toBeUndefined()
    expect(await message(v.file().mimetypes('image/*'), real)).toBeUndefined()
    expect(await message(v.file().extensions('jpg'), real)).toBe(
      'The file field must have one of the following extensions: jpg.',
    )
  })

  it('is not fooled by the case or parameters of the client type', async () => {
    for (const type of ['Image/PNG', 'image/png; x=1', ' IMAGE/PNG ']) {
      const fake = await upload('<html>not an image</html>', 'photo.png', type)
      expect(await message(v.file().image(), fake), type).toBe('The file field must be an image.')
      expect(await message(v.file().mimes('png'), fake), type).toBe(
        'The file field must be a file of type: png.',
      )
    }
  })

  it('takes the client type for files without a signature', async () => {
    const csv = await upload('a,b\n1,2\n', 'data.csv', 'text/csv')
    expect(await message(v.file().mimes('csv'), csv)).toBeUndefined()
    expect(await message(v.file().mimetypes('text/csv'), csv)).toBeUndefined()
  })

  it('refuses SVG images', async () => {
    const svg = await upload('<svg xmlns="http://www.w3.org/2000/svg"/>', 'a.svg', 'image/svg+xml')
    expect(await message(v.file().image(), svg)).toBe('The file field must be an image.')
  })

  it('checks image dimensions', async () => {
    const file = await upload(png(400, 200), 'a.png', 'image/png')
    expect(await message(v.file().dimensions({ minWidth: 100, ratio: 2 }), file)).toBeUndefined()
    expect(await message(v.file().dimensions({ maxHeight: 100 }), file)).toBe(
      'The file field has invalid image dimensions.',
    )
    const text = await upload('not an image', 'a.txt', 'text/plain')
    expect(await message(v.file().dimensions({ minWidth: 1 }), text)).toBe(
      'The file field has invalid image dimensions.',
    )
  })

  it('validates lists of files', async () => {
    const files = [await upload(png(1, 1), 'a.png', 'image/png'), 'nope']
    try {
      await validate(v.object({ photos: v.array(v.file().image()) }), { photos: files })
      expect.unreachable()
    } catch (error) {
      expect((error as ValidationException).errors).toEqual({
        'photos.1': ['The photos.1 field must be a file.'],
      })
    }
  })
})
