import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { AuthUser } from '@amphion/auth'
import { type Application, type Constructor, RequestContext, Str } from '@amphion/core'
import { HttpContext } from '@amphion/http'
import { Model } from '@amphion/orm'
import { AuthResponse } from './response.ts'

/** What a gate or policy method may return. `undefined` and `null` mean "no answer": denied. */
// biome-ignore lint/suspicious/noConfusingVoidType: gates that return nothing are valid (denied)
export type AbilityResult = boolean | AuthResponse | null | undefined | void

// biome-ignore lint/suspicious/noExplicitAny: abilities take any arguments the app passes
type AnyArgs = any[]

// The callbacks are declared as methods, whose parameters TypeScript checks bivariantly, so a
// gate can type its user as the app's model (`(user: User, post: Post) => ...`) even when the
// app has not set `AuthenticatesAs`.
interface Callbacks {
  ability(
    user: AuthUser,
    // biome-ignore lint/suspicious/noExplicitAny: abilities take any arguments the app passes
    ...args: any[]
  ): AbilityResult | Promise<AbilityResult>
  guestAbility(
    user: AuthUser | undefined,
    // biome-ignore lint/suspicious/noExplicitAny: abilities take any arguments the app passes
    ...args: any[]
  ): AbilityResult | Promise<AbilityResult>
  before(
    user: AuthUser,
    ability: string,
    args: readonly unknown[],
  ): AbilityResult | Promise<AbilityResult>
  after(
    user: AuthUser,
    ability: string,
    result: AuthResponse | undefined,
    args: readonly unknown[],
  ): AbilityResult | Promise<AbilityResult>
}

/** A gate: decides an ability for a user, given the arguments of the check. */
export type AbilityCallback = Callbacks['ability']

/** A gate that is called for guests too (`{ guests: true }`), with `undefined` as the user. */
export type GuestAbilityCallback = Callbacks['guestAbility']

/** Runs before every check; an answer other than `undefined` decides it. */
export type BeforeCallback = Callbacks['before']

/** Runs after every check; its answer counts only when the check gave none. */
export type AfterCallback = Callbacks['after']

/** Options of `Gate.define()`. */
export interface DefineOptions {
  /** Call the gate for guests too (with `undefined` as the user). Default: guests are denied. */
  guests?: boolean
}

/** A policy class: methods named after abilities, built through the container. */
export type PolicyClass = Constructor<object> & {
  /** Methods that may be called for guests (with `undefined` as the user). */
  guests?: readonly string[]
}

/** Any class, such as a model class. */
// biome-ignore lint/suspicious/noExplicitAny: matches every constructor
export type AnyClass = abstract new (...args: any[]) => unknown

/** Where to look for a model's policy: file paths relative to the app, without extension. */
export type PolicyGuesser = (model: AnyClass) => string | readonly string[]

/** @internal A defined ability. */
export interface Definition {
  callback: AbilityCallback
  guests: boolean
}

/** @internal Definitions shared by a gate and every `forUser()` copy of it. */
export class GateState {
  readonly abilities: Map<string, Definition> = new Map()
  readonly policies: Map<AnyClass, PolicyClass> = new Map()
  readonly discovered: Map<AnyClass, PolicyClass | null> = new Map()
  readonly before: BeforeCallback[] = []
  readonly after: AfterCallback[] = []
  guesser: PolicyGuesser = (model) => `app/Policies/${model.name}Policy`
}

/** The user of the current request, through `ctx.auth`, or `undefined`. */
async function requestUser(): Promise<AuthUser | undefined> {
  const ctx = RequestContext.get()?.instances.get(HttpContext) as HttpContext | undefined
  if (ctx === undefined) return undefined
  try {
    return await ctx.auth.user()
  } catch (error) {
    if ((error as { code?: unknown }).code === 'E_AUTH_NOT_AVAILABLE') return undefined
    throw error
  }
}

function isModelClass(value: unknown): value is typeof Model {
  return typeof value === 'function' && value.prototype instanceof Model
}

function denied(): AuthResponse {
  return AuthResponse.deny()
}

function toResponse(result: unknown): AuthResponse {
  if (result instanceof AuthResponse) return result
  return result === true ? AuthResponse.allow() : denied()
}

function answered(result: unknown): boolean {
  return result !== undefined && result !== null
}

/**
 * Authorization, like Laravel's `Gate`: abilities defined as callbacks, and policies (classes
 * per model). Reach it through the `Gate` facade. Checks are async, since they may read the
 * database. Guests are denied unless a gate or policy method allows them.
 *
 * ```ts
 * Gate.define('update-post', (user: User, post: Post) => user.id === post.user_id)
 * Gate.policy(Post, PostPolicy)
 *
 * if (await Gate.allows('update', post)) { ... }
 * await Gate.authorize('update', post) // throws E_UNAUTHORIZED_ACTION (403)
 * ```
 */
export class AccessGate {
  readonly #app: Application
  readonly #state: GateState
  readonly #user: () => Promise<AuthUser | undefined>

  constructor(
    app: Application,
    state: GateState = new GateState(),
    user: () => Promise<AuthUser | undefined> = requestUser,
  ) {
    this.#app = app
    this.#state = state
    this.#user = user
  }

  // Defining ---------------------------------------------------------------------------------

  /**
   * Defines an ability: a callback, or a policy method (`[PostPolicy, 'update']`). With
   * `{ guests: true }`, the callback is also called for guests, with `undefined` as the user.
   */
  define(ability: string, callback: GuestAbilityCallback, options: { guests: true }): this
  define(
    ability: string,
    callback: AbilityCallback | readonly [PolicyClass, string],
    options?: DefineOptions,
  ): this
  define(
    ability: string,
    callback: AbilityCallback | GuestAbilityCallback | readonly [PolicyClass, string],
    options: DefineOptions = {},
  ): this {
    const run: AbilityCallback = Array.isArray(callback)
      ? async (user, ...args) => {
          const [Policy, method] = callback as readonly [PolicyClass, string]
          const policy = (await this.#app.makeAsync(Policy)) as Record<string, unknown>
          const fn = policy[method]
          if (typeof fn !== 'function') return undefined
          return (fn as AbilityCallback).call(policy, user, ...args)
        }
      : (callback as AbilityCallback)
    this.#state.abilities.set(ability, { callback: run, guests: options.guests ?? false })
    return this
  }

  /** True when an ability is defined. */
  has(ability: string): boolean {
    return this.#state.abilities.has(ability)
  }

  /** The defined abilities. */
  abilities(): string[] {
    return [...this.#state.abilities.keys()]
  }

  /** Registers a model's policy: `Gate.policy(Post, PostPolicy)`. */
  policy(model: AnyClass, policy: PolicyClass): this {
    this.#state.policies.set(model, policy)
    return this
  }

  /** Adds a check that runs before every other; its answer (not `undefined`) decides. */
  before(callback: BeforeCallback): this {
    this.#state.before.push(callback)
    return this
  }

  /** Adds a check that runs after every other; it decides only when nothing else did. */
  after(callback: AfterCallback): this {
    this.#state.after.push(callback)
    return this
  }

  /**
   * Where to look for policies found by convention. Default: `app/Policies/<Model>Policy`, as
   * in Laravel.
   */
  guessPolicyNamesUsing(guesser: PolicyGuesser): this {
    this.#state.guesser = guesser
    this.#state.discovered.clear()
    return this
  }

  /** A gate that checks for another user, sharing every definition. */
  forUser(user: AuthUser | undefined): AccessGate {
    return new AccessGate(this.#app, this.#state, async () => user)
  }

  // Checking ---------------------------------------------------------------------------------

  /** True when the user may. */
  async allows(ability: string, ...args: AnyArgs): Promise<boolean> {
    return (await this.inspect(ability, ...args)).allowed()
  }

  /** True when the user may not. */
  async denies(ability: string, ...args: AnyArgs): Promise<boolean> {
    return !(await this.allows(ability, ...args))
  }

  /** True when the user may do every ability. */
  async check(abilities: string | readonly string[], ...args: AnyArgs): Promise<boolean> {
    for (const ability of typeof abilities === 'string' ? [abilities] : abilities) {
      if (!(await this.allows(ability, ...args))) return false
    }
    return true
  }

  /** True when the user may do at least one ability. */
  async any(abilities: readonly string[], ...args: AnyArgs): Promise<boolean> {
    for (const ability of abilities) if (await this.allows(ability, ...args)) return true
    return false
  }

  /** True when the user may do none of the abilities. */
  async none(abilities: readonly string[], ...args: AnyArgs): Promise<boolean> {
    return !(await this.any(abilities, ...args))
  }

  /** Throws when the user may not (`E_UNAUTHORIZED_ACTION`, 403); returns the response. */
  async authorize(ability: string, ...args: AnyArgs): Promise<AuthResponse> {
    return (await this.inspect(ability, ...args)).authorize()
  }

  /** The full answer, with its message, without throwing. */
  async inspect(ability: string, ...args: AnyArgs): Promise<AuthResponse> {
    const user = await this.#user()
    let result: unknown
    if (user !== undefined) {
      for (const before of this.#state.before) {
        result = await before(user, ability, args)
        if (answered(result)) break
      }
    }
    if (!answered(result)) result = await this.#callAuthCallback(user, ability, args)
    if (user !== undefined) {
      for (const after of this.#state.after) {
        const response = answered(result) ? toResponse(result) : undefined
        const outcome = await after(user, ability, response, args)
        if (!answered(result) && answered(outcome)) result = outcome
      }
    }
    return toResponse(result)
  }

  async #callAuthCallback(
    user: AuthUser | undefined,
    ability: string,
    args: readonly unknown[],
  ): Promise<unknown> {
    const target = args[0]
    const Policy = target === undefined ? undefined : await this.getPolicyFor(target)
    if (Policy !== undefined) {
      const method = Str.camel(ability)
      const policy = (await this.#app.makeAsync(Policy)) as Record<string, unknown>
      if (typeof policy[method] === 'function') {
        if (user === undefined && !(Policy.guests ?? []).includes(method)) return undefined
        if (user !== undefined && typeof policy.before === 'function') {
          const before = await (policy.before as BeforeCallback).call(policy, user, ability, args)
          if (answered(before)) return before
        }
        // A model class only selects the policy (`Gate.allows('create', Post)`).
        const rest = isModelClass(target) ? args.slice(1) : args
        return (policy[method] as AbilityCallback).call(policy, user as AuthUser, ...rest)
      }
    }
    const definition = this.#state.abilities.get(ability)
    if (definition === undefined) return undefined
    if (user === undefined && !definition.guests) return undefined
    return definition.callback(user as AuthUser, ...args)
  }

  // Policies ---------------------------------------------------------------------------------

  /**
   * The policy class for a model (or a model class): registered with `policy()`, or found by
   * convention in `app/Policies/<Model>Policy.ts`.
   */
  async getPolicyFor(target: unknown): Promise<PolicyClass | undefined> {
    const Class =
      typeof target === 'function'
        ? (target as AnyClass)
        : target instanceof Model
          ? (target.constructor as AnyClass)
          : undefined
    if (Class === undefined) return undefined
    for (let current: unknown = Class; typeof current === 'function'; ) {
      const registered = this.#state.policies.get(current as AnyClass)
      if (registered !== undefined) return registered
      current = Object.getPrototypeOf(current)
      if (current === Model || current === Function.prototype) break
    }
    if (!isModelClass(Class)) return undefined
    return this.#discover(Class)
  }

  async #discover(Class: AnyClass): Promise<PolicyClass | undefined> {
    if (this.#state.discovered.has(Class)) return this.#state.discovered.get(Class) ?? undefined
    let found: PolicyClass | null = null
    const guesses = this.#state.guesser(Class)
    for (const guess of typeof guesses === 'string' ? [guesses] : guesses) {
      const file = ['.ts', '.js']
        .map((extension) => join(this.#app.basePath, `${guess}${extension}`))
        .find((path) => existsSync(path))
      if (file === undefined) continue
      const module = (await import(pathToFileURL(file).href)) as { default?: unknown }
      if (typeof module.default === 'function') {
        found = module.default as PolicyClass
        break
      }
    }
    this.#state.discovered.set(Class, found)
    return found ?? undefined
  }
}
