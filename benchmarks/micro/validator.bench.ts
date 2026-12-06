// Amphion's validator against VineJS and Zod on the same form: a valid signup and an invalid one.
// VineJS and Zod are dev dependencies of the benchmarks only, as the comparison (plan §9a).
import { v, validate } from '@amphion/validator'
import vine from '@vinejs/vine'
import { bench, do_not_optimize, group, summary } from 'mitata'
import { z } from 'zod'

const valid = {
  name: 'Ada Lovelace',
  email: 'ada@example.test',
  password: 'correct horse battery',
  age: '36',
  terms: 'on',
  tags: ['math', 'engines'],
}
const invalid = { name: '', email: 'nope', password: 'short', age: 'x', terms: 'off', tags: [1] }

const amphion = v.object({
  name: v.string().max(255),
  email: v.string().email().max(255),
  password: v.string().min(8),
  age: v.integer().min(18),
  terms: v.boolean().accepted(),
  tags: v.array(v.string().max(20)),
})

const vineValidator = vine.compile(
  vine.object({
    name: vine.string().maxLength(255),
    email: vine.string().email().maxLength(255),
    password: vine.string().minLength(8),
    age: vine.number().min(18),
    terms: vine.accepted(),
    tags: vine.array(vine.string().maxLength(20)),
  }),
)

const zodSchema = z.object({
  name: z.string().min(1).max(255),
  email: z.string().email().max(255),
  password: z.string().min(8),
  age: z.coerce.number().int().min(18),
  terms: z.literal('on'),
  tags: z.array(z.string().max(20)),
})

async function settle(promise: Promise<unknown>): Promise<unknown> {
  try {
    return await promise
  } catch (error) {
    return error
  }
}

summary(() => {
  group('validator: valid signup', () => {
    bench('amphion', async () => do_not_optimize(await validate(amphion, valid)))
    bench('vinejs (compiled)', async () => do_not_optimize(await vineValidator.validate(valid)))
    bench('zod', async () => do_not_optimize(await zodSchema.safeParseAsync(valid)))
  })
  group('validator: invalid signup', () => {
    bench('amphion', async () => do_not_optimize(await settle(validate(amphion, invalid))))
    bench('vinejs (compiled)', async () =>
      do_not_optimize(await settle(vineValidator.validate(invalid))),
    )
    bench('zod', async () => do_not_optimize(await zodSchema.safeParseAsync(invalid)))
  })
})
