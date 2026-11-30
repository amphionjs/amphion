import type { HttpContext } from '../../context.ts'
import { InvalidSignatureException } from '../../exceptions/errors.ts'
import { UrlGenerator } from '../../routing/url-generator.ts'
import type { NextFn } from '../middleware.ts'

/**
 * Refuses requests whose URL has no valid signature, with `403 E_INVALID_SIGNATURE`. It is the
 * `signed` alias, as in Laravel: `.middleware('signed')`, or `'signed:relative'` for URLs made
 * with `absolute: false`.
 */
export class ValidateSignature {
  handle(ctx: HttpContext, next: NextFn, ...params: string[]): Promise<void> {
    const valid = ctx.container
      .make(UrlGenerator)
      .hasValidSignature(ctx.request, { absolute: !params.includes('relative') })
    if (!valid) throw new InvalidSignatureException('Invalid signature.')
    return next()
  }
}
