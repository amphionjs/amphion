# @amphion/authorization: rules for agents

Gates and policies. The repository-wide rules in the root `AGENTS.md` apply; these add to them.

1. **Deny by default.** No answer (`undefined`, `null`, an unknown ability, a missing policy method) is a denial. Guests are denied without calling the gate, unless it was defined with `{ guests: true }` or the policy lists the method in `static guests`.
2. **Checks are async** and take the user from the current request (`ctx.auth`); `forUser()` shares every definition. The gate is a singleton: never store a user in it.
3. **One exception class.** Denials throw `@amphion/validator`'s `AuthorizationException` (the class Form Requests throw), with the response's message, status and code; `denyAsNotFound()` throws a plain 404.
4. **Policies are built through the container** (`makeAsync`) on each check, and found by `Gate.policy()` or by convention (`app/Policies/<Model>Policy.ts`).
5. **Callback types stay bivariant in the user** (declared as methods), so apps can type gates with their own `User`. `pnpm docs:check` covers this.
6. **The `can` middleware binds route models first** through `Router.substituteBindings()`, since the router binds them only before the action.
