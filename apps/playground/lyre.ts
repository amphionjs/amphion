// CLI entry of the playground, like Laravel's artisan: node lyre.ts <command>.
// In this monorepo, run it as `pnpm lyre <command>` so packages resolve to their source.
import { Lyre } from '@amphion/cli'
import app from '#bootstrap/app.ts'

await Lyre.handle(app, process.argv.slice(2))
