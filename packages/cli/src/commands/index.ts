import type { CommandEntry } from '../kernel.ts'

/** The commands @amphion/cli provides, loaded when the kernel discovers commands. */
export const builtInCommands: readonly CommandEntry[] = [
  () => import('./about.ts'),
  () => import('./env-check.ts'),
  () => import('./help.ts'),
  () => import('./key-generate.ts'),
  () => import('./list.ts'),
  () => import('./make-command.ts'),
  () => import('./make-config.ts'),
  () => import('./make-controller.ts'),
  () => import('./make-exception.ts'),
  () => import('./make-middleware.ts'),
  () => import('./make-provider.ts'),
  () => import('./make-request.ts'),
  () => import('./make-rule.ts'),
  () => import('./make-test.ts'),
  () => import('./serve.ts'),
  () => import('./stub-publish.ts'),
  () => import('./tinker.ts'),
]
