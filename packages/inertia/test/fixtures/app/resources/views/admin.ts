import { html, type SafeHtml } from '@amphion/http'
import type { RootViewData } from '../../../../../src/index.ts'

export default ({ body }: RootViewData): SafeHtml => html`<main class="admin">${body}</main>`
