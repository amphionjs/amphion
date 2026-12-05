import type { HttpContext } from '@amphion/http'
import { ValidationException, vine } from '@amphion/validator'
import User from '#app/Models/User.ts'

/**
 * Issues API tokens to clients such as mobile apps, as in Laravel Sanctum's documentation:
 * POST /api/tokens with an email, a password and a device name. The route is throttled
 * (`api-tokens` in AppServiceProvider).
 */
export default class TokensController {
  async store({ auth, request, response }: HttpContext) {
    const { email, password, device_name } = await request.validate(
      vine.object({
        email: vine.string().email(),
        password: vine.string(),
        device_name: vine.string().maxLength(255),
      }),
    )
    if (!(await auth.guard('web').validate({ email, password }))) {
      throw new ValidationException({ email: ['The provided credentials are incorrect.'] })
    }
    const user = await User.query().where('email', email).firstOrFail()
    const { plainTextToken } = await user.createToken(device_name)
    response.status(201).json({ token: plainTextToken })
  }
}
