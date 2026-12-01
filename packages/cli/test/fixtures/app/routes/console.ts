import { Lyre } from '../../../../src/index.ts'

Lyre.command('inspire {--author}', function (command) {
  this.comment('Simplicity is the ultimate sophistication.')
  if (command.option('author')) this.line('Leonardo da Vinci')
}).purpose('Display an inspiring quote')
