import { Exception } from '@amphion/core'
import { describe, expect, it } from 'vitest'
import { parseStack } from '../src/exceptions/debug-page.ts'
import { Route } from '../src/index.ts'
import { serve } from './helpers.ts'

describe('parseStack', () => {
  it('reads V8 frames and tells app code from Node and packages', () => {
    const frames = parseStack(
      [
        'Error: boom',
        '    at UsersController.show (file:///srv/app/app/Http/Controllers/UsersController.ts:12:11)',
        '    at async Router.dispatch (/srv/app/node_modules/@amphion/http/dist/router.js:40:5)',
        '    at /srv/app/routes/web.ts:3:9',
        '    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)',
      ].join('\n'),
    )
    expect(frames).toEqual([
      {
        fn: 'UsersController.show',
        file: '/srv/app/app/Http/Controllers/UsersController.ts',
        line: 12,
        column: 11,
        app: true,
      },
      {
        fn: 'Router.dispatch',
        file: '/srv/app/node_modules/@amphion/http/dist/router.js',
        line: 40,
        column: 5,
        app: false,
      },
      { fn: undefined, file: '/srv/app/routes/web.ts', line: 3, column: 9, app: true },
      {
        fn: 'process.processTicksAndRejections',
        file: 'node:internal/process/task_queues',
        line: 105,
        column: 5,
        app: false,
      },
    ])
  })
})

describe('the development error page', () => {
  it('shows the code, the fix hint and the causes, and copies them as Markdown', async () => {
    const { request } = await serve({
      environment: 'local',
      config: { app: { debug: true } },
      routes: () =>
        Route.get('/fail', () => {
          throw new Exception('The report could not be built.', {
            code: 'E_REPORT_FAILED',
            help: 'Run node lyre.ts reports:install first.',
            cause: new RangeError('row limit reached'),
          })
        }),
    })
    const secret = ['very', 'secret'].join('-')
    const html = await (
      await request(`/fail?signature=${secret}&user[password]=${secret}&user[name]=ann`)
    ).text()
    expect(html).toContain('E_REPORT_FAILED')
    expect(html).toContain('<p class="help">Run node lyre.ts reports:install first.</p>')
    expect(html).toContain('Caused by <span class="kind">RangeError</span>')
    expect(html).toContain('row limit reached')
    expect(html).not.toContain(secret)
    expect(html).toContain('ann')
    const markdown = /<textarea id="markdown" readonly>([\s\S]*?)<\/textarea>/.exec(html)?.[1] ?? ''
    expect(markdown).toContain('# Exception (E_REPORT_FAILED)')
    expect(markdown).toContain('Fix: Run node lyre.ts reports:install first.')
    expect(markdown).toContain('## Caused by RangeError')
    expect(markdown).toContain('signature=%5Bredacted%5D')
  })
})
