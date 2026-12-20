import { html, type SafeHtml } from '@amphion/http'
import type { RootViewData } from '../../../../../src/index.ts'

export default ({ head, body, title }: RootViewData): SafeHtml =>
  html`<!doctype html><html><head>${head}<title>${title ?? 'App'}</title></head><body>${body}</body></html>`
