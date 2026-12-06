import { FormRequest, v } from '@amphion/validator'

/** Validates changes to a post: every field is optional. */
export default class UpdatePostRequest extends FormRequest {
  rules() {
    return v.object({
      title: v.string().trim().min(3).max(120).sometimes(),
      body: v.string().min(10).sometimes(),
      published: v.boolean().sometimes(),
    })
  }
}
