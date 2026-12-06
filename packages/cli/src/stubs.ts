// The built-in stubs of the make:* generators. `{{ name }}` placeholders are filled in by the
// generator. `node lyre.ts stub:publish` copies them to the app's `stubs/` folder, where they
// take precedence, so teams can change what generators write.
//
// Generated files follow the repository rules: `static inject` / `static methods` for
// dependencies, `import type` for types, and `.ts` extensions on relative imports.

const controller = `/**
 * Add actions as methods that take the HttpContext:
 *
 *   index({ request, response }: HttpContext) {}
 *
 * and point a route at them: Route.get('/path', [{{ className }}, 'index']).
 */
export default class {{ className }} {
  //
}
`

const controllerResource = `import type { HttpContext } from '@amphion/http'

/** Route it with Route.resource('{{ resource }}', {{ className }}). */
export default class {{ className }} {
  /** Display a listing of the resource. */
  async index(ctx: HttpContext) {
    //
  }

  /** Show the form for creating a new resource. */
  async create(ctx: HttpContext) {
    //
  }

  /** Store a newly created resource. */
  async store(ctx: HttpContext) {
    //
  }

  /** Display the resource: ctx.params.{{ parameter }}. */
  async show(ctx: HttpContext) {
    //
  }

  /** Show the form for editing the resource. */
  async edit(ctx: HttpContext) {
    //
  }

  /** Update the resource. */
  async update(ctx: HttpContext) {
    //
  }

  /** Remove the resource. */
  async destroy(ctx: HttpContext) {
    //
  }
}
`

const controllerApi = `import type { HttpContext } from '@amphion/http'

/** Route it with Route.apiResource('{{ resource }}', {{ className }}). */
export default class {{ className }} {
  /** Display a listing of the resource. */
  async index(ctx: HttpContext) {
    //
  }

  /** Store a newly created resource. */
  async store(ctx: HttpContext) {
    //
  }

  /** Display the resource: ctx.params.{{ parameter }}. */
  async show(ctx: HttpContext) {
    //
  }

  /** Update the resource. */
  async update(ctx: HttpContext) {
    //
  }

  /** Remove the resource. */
  async destroy(ctx: HttpContext) {
    //
  }
}
`

const controllerInvokable = `import type { HttpContext } from '@amphion/http'

/** A single-action controller. Route it with Route.get('/path', {{ className }}). */
export default class {{ className }} {
  async handle(ctx: HttpContext) {
    //
  }
}
`

const middleware = `import type { HttpContext, NextFn } from '@amphion/http'

export default class {{ className }} {
  async handle(ctx: HttpContext, next: NextFn) {
    // Runs before the route.
    await next()
    // Runs after the route, with the response ready in ctx.response.
  }
}
`

const request = `import { FormRequest, v } from '@amphion/validator'

export default class {{ className }} extends FormRequest {
  /** Whether the user may make this request. */
  authorize() {
    return true
  }

  /** The validation rules. In a controller, \`await request.validated()\` returns typed data. */
  rules() {
    return v.object({
      //
    })
  }
}
`

const rule = `import type { ValidationRule } from '@amphion/validator'

export default class {{ className }} implements ValidationRule {
  /** Calls \`fail()\` with a message when the value is invalid. May be async. */
  validate(attribute: string, value: unknown, fail: (message: string) => void): void {
    //
  }
}
`

const exception = `import { Exception } from '@amphion/core'

export default class {{ className }} extends Exception {
  static override status = 500
  static override code: string | undefined = '{{ code }}'
}
`

const command = `import { Command } from '@amphion/cli'

export default class {{ className }} extends Command {
  static signature = '{{ command }}'
  static description = 'Command description'

  async handle() {
    //
  }
}
`

const provider = `import { ServiceProvider } from '@amphion/core'

export default class {{ className }} extends ServiceProvider {
  /** Bind things into the container. Do not resolve other services here. */
  register(): void {
    //
  }

  /** Runs once every provider has registered. */
  boot(): void {
    //
  }
}
`

const config = `import { defineConfig } from '@amphion/core'

// Read it with config('{{ key }}.something'). Values from .env come through bootstrap/env.ts.
export default defineConfig({
  //
})
`

const testFeature = `import { HttpServer } from '@amphion/http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import app from '#bootstrap/app.ts'

let base: string

beforeAll(async () => {
  await app.boot()
  const { port } = await app.make(HttpServer).listen(0, '127.0.0.1')
  base = \`http://127.0.0.1:\${port}\`
})

afterAll(() => app.terminate())

describe('{{ title }}', () => {
  it('returns a successful response', async () => {
    const response = await fetch(\`\${base}/\`)
    expect(response.status).toBe(200)
  })
})
`

const testUnit = `import { describe, expect, it } from 'vitest'

describe('{{ title }}', () => {
  it('works', () => {
    expect(true).toBe(true)
  })
})
`

/** The built-in stubs, by name. */
export const STUBS: Readonly<Record<string, string>> = {
  controller,
  'controller.resource': controllerResource,
  'controller.api': controllerApi,
  'controller.invokable': controllerInvokable,
  middleware,
  request,
  rule,
  exception,
  command,
  provider,
  config,
  'test.feature': testFeature,
  'test.unit': testUnit,
}
