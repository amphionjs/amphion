// Closure commands, like Laravel's routes/console.php. The lyre kernel loads this file.
import { Lyre } from '@amphion/cli'

Lyre.command('inspire', function () {
  this.comment('Simplicity is the ultimate sophistication. (Leonardo da Vinci)')
}).purpose('Display an inspiring quote')
