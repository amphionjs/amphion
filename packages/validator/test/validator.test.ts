import { resolve } from '@amphion/core'
import { type HttpContext, Route } from '@amphion/http'
import type { StandardSchemaV1 } from '@standard-schema/spec'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { serve } from '../../http/test/helpers.ts'
import {
  AuthorizationException,
  FormRequest,
  ValidationException,
  validate,
  vine,
} from '../src/index.ts'

const json = (body: unknown, accept = 'application/json'): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', accept },
  body: JSON.stringify(body),
})

/** A minimal Standard Schema validator, as Zod or Valibot would provide. */
function standardNumber(): StandardSchemaV1<unknown, { n: number }> {
  return {
    '~standard': {
      version: 1,
      vendor: 'test',
      validate(value) {
        const n = (value as { n?: unknown } | null)?.n
        return typeof n === 'number'
          ? { value: { n } }
          : { issues: [{ message: 'n must be a number', path: [{ key: 'n' }] }] }
      },
    },
  }
}

describe('validate()', () => {
  it('returns typed output for VineJS schemas and compiled validators', async () => {
    const schema = vine.object({ email: vine.string().email(), age: vine.number().optional() })
    const output = await validate(schema, { email: 'a@b.test', age: '42' })
    expect(output).toEqual({ email: 'a@b.test', age: 42 })
    expectTypeOf(output).toEqualTypeOf<{ email: string; age?: number | undefined }>()

    const compiled = vine.compile(vine.object({ name: vine.string() }))
    expect(await validate(compiled, { name: 'Ann' })).toEqual({ name: 'Ann' })
  })

  it('collects every message by field, with dot paths', async () => {
    const schema = vine.object({
      title: vine.string().minLength(3),
      items: vine.array(vine.object({ name: vine.string() })),
    })
    const error = await validate(schema, { title: 'x', items: [{ name: 1 }] }).catch(
      (e: unknown) => e,
    )
    expect(error).toBeInstanceOf(ValidationException)
    const exception = error as ValidationException
    expect(exception.status).toBe(422)
    expect(exception.code).toBe('E_VALIDATION_ERROR')
    expect(exception.errors).toEqual({
      title: ['The title field must have at least 3 characters'],
      'items.0.name': ['The name field must be a string'],
    })
    expect(exception.message).toBe(
      'The title field must have at least 3 characters (and 1 more error)',
    )
  })

  it('accepts any Standard Schema validator', async () => {
    expect(await validate(standardNumber(), { n: 1 })).toEqual({ n: 1 })
    const error = (await validate(standardNumber(), {}).catch(
      (e: unknown) => e,
    )) as ValidationException
    expect(error.errors).toEqual({ n: ['n must be a number'] })
    expectTypeOf(await validate(standardNumber(), { n: 2 })).toEqualTypeOf<{ n: number }>()
  })

  it('uses custom messages and field names', async () => {
    const error = (await validate(
      vine.object({ published_at: vine.string() }),
      {},
      {
        messages: { required: 'Please fill in the {{ field }}.' },
        attributes: { published_at: 'publish date' },
      },
    ).catch((e: unknown) => e)) as ValidationException
    expect(error.errors).toEqual({ published_at: ['Please fill in the publish date.'] })
  })

  it('refuses values that are not schemas', async () => {
    await expect(validate({} as never, {})).rejects.toThrow('neither a VineJS schema')
  })
})

class StorePostRequest extends FormRequest {
  static ruleCalls = 0

  authorize() {
    return this.request.header('x-role') !== 'guest'
  }

  rules() {
    StorePostRequest.ruleCalls++
    return vine.object({
      title: vine.string().trim().minLength(3),
      body: vine.string().minLength(10),
      draft: vine.boolean().optional(),
    })
  }

  messages() {
    return { 'title.minLength': 'The title is too short.' }
  }
}

class PostsController {
  static methods = { store: [StorePostRequest] } as const

  async store({ response }: HttpContext, request: StorePostRequest) {
    const data = await request.validated()
    expectTypeOf(data).toEqualTypeOf<{ title: string; body: string; draft?: boolean | undefined }>()
    await request.validated() // memoized: rules() runs once per request
    response.status(201).json(data)
  }

  async update(_ctx: HttpContext, request = resolve(StorePostRequest)) {
    return { updated: await request.validated() }
  }
}

describe('FormRequest', () => {
  const routes = () => {
    Route.post('/posts', [PostsController, 'store'])
    Route.put('/posts/{id}', [PostsController, 'update'])
    Route.post('/inline', async ({ request }) => {
      const data = await request.validate(vine.object({ email: vine.string().email() }))
      expectTypeOf(data).toEqualTypeOf<{ email: string }>()
      return data
    })
  }

  it('validates in a controller and returns the typed output', async () => {
    const { request } = await serve({ routes })
    StorePostRequest.ruleCalls = 0
    const response = await request(
      '/posts',
      json({ title: '  Hello  ', body: 'A long enough body', draft: 'on' }),
    )
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({
      title: 'Hello',
      body: 'A long enough body',
      draft: true,
    })
    expect(StorePostRequest.ruleCalls).toBe(1)
  })

  it("answers 422 with Laravel's JSON shape", async () => {
    const { request } = await serve({ routes })
    const response = await request('/posts', json({ title: 'x' }))
    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({
      message: 'The title is too short. (and 1 more error)',
      errors: {
        title: ['The title is too short.'],
        body: ['The body field must be defined'],
      },
    })
  })

  it('answers 422 with an error page for browsers', async () => {
    const { request } = await serve({ routes })
    const response = await request('/posts', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html' },
      body: 'title=x&body=',
    })
    expect(response.status).toBe(422)
    const html = await response.text()
    expect(html).toContain('422 Unprocessable Entity')
    expect(html).toContain('<li><code>title</code>: The title is too short.</li>')
    // The empty field became null, so it counts as missing, as with Laravel's middleware.
    expect(html).toContain('<li><code>body</code>: The body field must be defined</li>')
  })

  it('answers 403 when authorize() returns false', async () => {
    const { request } = await serve({ routes })
    const response = await request('/posts', {
      ...json({ title: 'Hello', body: 'A long enough body' }),
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'x-role': 'guest',
      },
    })
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({
      message: 'This action is unauthorized.',
      code: 'E_UNAUTHORIZED_ACTION',
    })
    expect(new AuthorizationException().status).toBe(403)
  })

  it('works with resolve() in a default parameter, and with form fields', async () => {
    const { request } = await serve({ routes })
    const response = await request('/posts/1', {
      method: 'PUT',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: 'title=Hello&body=A+long+enough+body&draft=',
    })
    expect(await response.json()).toEqual({
      updated: { title: 'Hello', body: 'A long enough body' },
    })
  })

  it('adds request.validate() for inline validation', async () => {
    const { request } = await serve({ routes })
    expect(await (await request('/inline', json({ email: 'a@b.test' }))).json()).toEqual({
      email: 'a@b.test',
    })
    const invalid = await request('/inline', json({ email: 'nope' }))
    expect(invalid.status).toBe(422)
    expect(await invalid.json()).toEqual({
      message: 'The email field must be a valid email address',
      errors: { email: ['The email field must be a valid email address'] },
    })
  })
})
