import { randomBytes } from 'node:crypto'
import { copyFile, mkdir, rename, unlink } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import mime from 'mime-types'

/** What the body parser knows about an uploaded file. */
export interface UploadedFileOptions {
  fieldName: string
  clientName: string
  type: string
  size: number
  tmpPath: string
}

/**
 * A file uploaded with a `multipart/form-data` request, like Laravel's `UploadedFile`. It is
 * written to a temporary file while the request body is read, and that file is deleted when the
 * response finishes, so call {@link move} to keep it.
 *
 * `clientName` and `type` come from the client and cannot be trusted: never use them as a path,
 * and check the content yourself when the type matters.
 */
export class UploadedFile {
  /** The form field the file was sent in. */
  readonly fieldName: string
  /** The file name the client sent, without any folder. Untrusted. */
  readonly clientName: string
  /** The MIME type the client sent. Untrusted. */
  readonly type: string
  /** The size in bytes. */
  readonly size: number
  #path: string
  #moved = false

  constructor(options: UploadedFileOptions) {
    this.fieldName = options.fieldName
    this.clientName = options.clientName
    this.type = options.type
    this.size = options.size
    this.#path = options.tmpPath
  }

  /** Where the file is now: the temporary path, or where {@link move} put it. */
  get path(): string {
    return this.#path
  }

  /** True once {@link move} has kept the file. */
  get moved(): boolean {
    return this.#moved
  }

  /** The extension of the client's file name, lower-case and without the dot. Untrusted. */
  clientExtension(): string {
    return extname(this.clientName).slice(1).toLowerCase()
  }

  /** The usual extension for the client's MIME type (`'png'` for `image/png`). Untrusted. */
  guessExtension(): string | undefined {
    return mime.extension(this.type) || undefined
  }

  /** A random file name with the guessed extension, like Laravel's `hashName()`. */
  hashName(): string {
    const extension = this.guessExtension() ?? this.clientExtension()
    const name = randomBytes(20).toString('hex')
    return extension ? `${name}.${extension}` : name
  }

  /**
   * Moves the file into `directory` and returns its new path. Without `name` it gets a random
   * {@link hashName}; a given name is reduced to its last path segment, so it cannot leave the
   * folder.
   */
  async move(directory: string, name?: string): Promise<string> {
    const target = join(directory, name === undefined ? this.hashName() : basename(name))
    await mkdir(directory, { recursive: true })
    try {
      await rename(this.#path, target)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
      await copyFile(this.#path, target)
      await unlink(this.#path)
    }
    this.#path = target
    this.#moved = true
    return target
  }
}
