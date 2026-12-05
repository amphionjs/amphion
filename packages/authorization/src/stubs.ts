// The stubs of the authorization generators. `node lyre.ts stub:publish` copies them to the
// app's `stubs/` folder, where they take precedence.

const policy = `import type User from '#app/Models/User.ts'

export default class {{ className }} {
  //
}
`

const policyModel = `import type {{ model }} from '#app/Models/{{ model }}.ts'
import type User from '#app/Models/User.ts'

export default class {{ className }} {
  /** Can the user view any {{ modelPlural }}? */
  viewAny(user: User): boolean {
    return false
  }

  /** Can the user view the {{ modelVariable }}? */
  view(user: User, {{ modelVariable }}: {{ model }}): boolean {
    return false
  }

  /** Can the user create {{ modelPlural }}? */
  create(user: User): boolean {
    return false
  }

  /** Can the user update the {{ modelVariable }}? */
  update(user: User, {{ modelVariable }}: {{ model }}): boolean {
    return false
  }

  /** Can the user delete the {{ modelVariable }}? */
  delete(user: User, {{ modelVariable }}: {{ model }}): boolean {
    return false
  }

  /** Can the user restore the {{ modelVariable }}? */
  restore(user: User, {{ modelVariable }}: {{ model }}): boolean {
    return false
  }

  /** Can the user permanently delete the {{ modelVariable }}? */
  forceDelete(user: User, {{ modelVariable }}: {{ model }}): boolean {
    return false
  }
}
`

export const AUTHORIZATION_STUBS: Readonly<Record<string, string>> = {
  policy,
  'policy.model': policyModel,
}
