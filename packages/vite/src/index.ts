/**
 * @amphion/vite: the tags that load an app's scripts and styles from Vite's dev server or its
 * build manifest (Laravel's `@vite`), asset URLs, and the Vite plugin (`@amphion/vite/plugin`).
 */
export { type ViteConfig, ViteServiceProvider } from './provider.ts'
export {
  type Manifest,
  type ManifestChunk,
  Vite,
  ViteManifestException,
  type ViteOptions,
} from './vite.ts'
