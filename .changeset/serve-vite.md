---
'@amphion/cli': minor
---

`lyre serve` starts Vite's dev server next to the app when it has a `vite.config.ts` (`--no-vite` to skip it), and stops both together. Node loads the Vite config (`--configLoader native`), so flags such as `--conditions` reach its imports.
