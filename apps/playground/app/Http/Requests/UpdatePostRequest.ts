import { FormRequest, vine } from '@amphion/validator'

/** Validates changes to a post: every field is optional. */
export default class UpdatePostRequest extends FormRequest {
  rules() {
    return vine.object({
      title: vine.string().trim().minLength(3).maxLength(120).optional(),
      body: vine.string().minLength(10).optional(),
      published: vine.boolean().optional(),
    })
  }
}
