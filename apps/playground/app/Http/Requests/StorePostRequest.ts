import { FormRequest, v } from '@amphion/validator'

/** Validates a new post. */
export default class StorePostRequest extends FormRequest {
  rules() {
    return v.object({
      title: v.string().trim().min(3).max(120),
      body: v.string().min(10),
      published: v.boolean().sometimes(),
    })
  }
}
