// Closure commands, like Laravel's routes/console.php. Class commands go in app/Console/Commands.
import { Lyre } from '@amphion/cli'

Lyre.command('inspire', function () {
  this.comment('Simplicity is the ultimate sophistication. (Leonardo da Vinci)')
}).purpose('Display an inspiring quote')
