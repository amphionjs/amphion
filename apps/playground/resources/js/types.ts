// Types shared by the pages. Type-only imports from server code are erased by Vite, so the
// browser bundle never contains it.
import { usePage } from '@inertiajs/react'
import type { SharedProps } from '#app/Http/Middleware/HandleInertiaRequests.ts'

export type { SharedProps }

/** The props every page has (HandleInertiaRequests.share()). */
export function useShared(): SharedProps {
  return usePage().props as unknown as SharedProps
}
