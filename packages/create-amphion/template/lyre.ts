// The command line, like Laravel's artisan: node lyre.ts list
import { Lyre } from '@amphion/cli'
import app from '#bootstrap/app.ts'

await Lyre.handle(app, process.argv.slice(2))
