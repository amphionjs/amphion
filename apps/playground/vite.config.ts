// Vite builds resources/js into public/build (vite build) and bootstrap/ssr/ssr.js
// (vite build --ssr); `node lyre.ts serve` runs its dev server next to the app.
import amphion from '@amphion/vite/plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [amphion({ input: 'resources/js/app.tsx', ssr: 'resources/js/ssr.tsx' }), react()],
})
