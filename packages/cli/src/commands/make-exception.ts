import { Str } from '@amphion/core'
import { GeneratorCommand, parseClassName } from '../generator.ts'

/** `make:exception PaymentDeclined` writes app/Exceptions/PaymentDeclined.ts (E_PAYMENT_DECLINED). */
export default class MakeExceptionCommand extends GeneratorCommand {
  static signature = `make:exception
    {name : The name of the exception}
    {--force : Overwrite the exception if it already exists}`
  static description = 'Create a new exception class'

  handle(): void {
    const name = parseClassName(this.argument('name'))
    const base = name.className.replace(/(Exception|Error)$/, '') || name.className
    this.writeFromStub(
      'exception',
      `app/Exceptions/${name.path}.ts`,
      { className: name.className, code: `E_${Str.snake(base).toUpperCase()}` },
      { type: 'Exception', force: this.option('force') === true },
    )
    this.report()
  }
}
