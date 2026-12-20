import type { InertiaConfig } from '@amphion/inertia'
import env from '#bootstrap/env.ts'

// Inertia: React pages rendered on the server, in this process, from bootstrap/ssr/ssr.js
// (`pnpm --filter playground build`). Without a build, pages render in the browser.
export default {
  ssr: {
    enabled: env.get('INERTIA_SSR'),
  },
} satisfies InertiaConfig
