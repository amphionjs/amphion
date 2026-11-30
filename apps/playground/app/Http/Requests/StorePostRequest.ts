import { FormRequest, vine } from '@amphion/validator'

/** Validates a new post. */
export default class StorePostRequest extends FormRequest {
  rules() {
    return vine.object({
      title: vine.string().trim().minLength(3).maxLength(120),
      body: vine.string().minLength(10),
      published: vine.boolean().optional(),
    })
  }
}
