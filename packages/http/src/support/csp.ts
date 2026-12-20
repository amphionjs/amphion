import { NoRequestScopeException, RequestContext } from '@amphion/core'
import { HttpContext } from '../context.ts'

/**
 * The current response's CSP nonce, for an inline `<script nonce="…">` or `<style nonce="…">`
 * that the default policy should allow. See `response.cspNonce()`.
 */
export function cspNonce(): string {
  const ctx = RequestContext.get()?.instances.get(HttpContext) as HttpContext | undefined
  if (ctx === undefined) {
    throw new NoRequestScopeException('cspNonce() is only available while a request is handled.')
  }
  return ctx.response.cspNonce()
}
