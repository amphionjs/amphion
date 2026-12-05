/**
 * @amphion/authorization: gates and policies, like Laravel's. `Gate.define()`, policy classes
 * found by model name, `ctx.authorize()`, the `can` middleware and `route.can()`.
 */

// Adds ctx.authorize() and route.can().
import './augment.ts'

export { AuthorizationException } from '@amphion/validator'
export { Gate, gate } from './facade.ts'
export {
  type AbilityCallback,
  type AbilityResult,
  AccessGate,
  type AfterCallback,
  type AnyClass,
  type BeforeCallback,
  type DefineOptions,
  type GuestAbilityCallback,
  type PolicyClass,
  type PolicyGuesser,
} from './gate.ts'
export { Authorize, authorizeRoute } from './middleware.ts'
export { AuthorizationServiceProvider } from './provider.ts'
export { AuthResponse } from './response.ts'
