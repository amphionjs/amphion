// The stubs of the ORM generators. `node lyre.ts stub:publish` copies them to the app's
// `stubs/` folder, where they take precedence.

const model = `import { Model } from '@amphion/orm'

export default class {{ className }} extends Model {
  /** The attributes that may be mass assigned. */
  static fillable: string[] = []

  declare id: number
  declare created_at: Temporal.Instant | null
  declare updated_at: Temporal.Instant | null
}
`

const modelWithFactory = `import { Model } from '@amphion/orm'
import {{ className }}Factory from '#database/factories/{{ path }}Factory.ts'

export default class {{ className }} extends Model {
  /** The attributes that may be mass assigned. */
  static fillable: string[] = []

  declare id: number
  declare created_at: Temporal.Instant | null
  declare updated_at: Temporal.Instant | null

  /** The model's factory: {{ className }}.factory().create(). */
  static newFactory(): {{ className }}Factory {
    return {{ className }}Factory.new()
  }
}
`

const factory = `import { Factory } from '@amphion/orm'
import {{ model }} from '#app/Models/{{ modelPath }}.ts'

export default class {{ className }} extends Factory<{{ model }}> {
  model = {{ model }}

  /**
   * The model's default attributes. this.faker makes fake data (it needs @faker-js/faker,
   * which new apps have): name: this.faker.person.fullName()
   */
  definition() {
    return {
      //
    }
  }
}
`

/** The ORM package's stubs, by name. */
export const ORM_STUBS: Readonly<Record<string, string>> = {
  model,
  'model.factory': modelWithFactory,
  factory,
}
