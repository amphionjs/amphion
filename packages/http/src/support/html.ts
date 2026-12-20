// Escaped HTML for server-rendered markup such as Inertia's root view. Every value put into
// `html` is escaped, like Blade's {{ }}; wrap markup you built yourself in raw().

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/**
 * Markup that is already safe, so `html` puts it in as it is. A handler may return one; it is
 * sent as HTML.
 */
export class SafeHtml {
  readonly value: string
  constructor(value: string) {
    this.value = value
  }
  toString(): string {
    return this.value
  }
}

/** Marks markup as safe. Never pass it user input. */
export function raw(markup: string): SafeHtml {
  return new SafeHtml(markup)
}

/** Escapes text for HTML text and quoted attribute values. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPES[char] ?? char)
}

function render(value: unknown): string {
  if (value instanceof SafeHtml) return value.value
  if (Array.isArray(value)) return value.map(render).join('')
  if (value === null || value === undefined || value === false) return ''
  return escapeHtml(value)
}

/**
 * A template of escaped HTML: html`<p>Hello, ${name}</p>`. Values are escaped, `SafeHtml` is put
 * in as it is, lists are joined, and `null`, `undefined` and `false` print nothing.
 *
 * Escaping protects text and quoted attribute values. It cannot make a value safe inside a
 * `<script>` or `<style>` element, an unquoted attribute, or a URL attribute such as `href`
 * (a `javascript:` URL stays a script).
 */
export function html(strings: TemplateStringsArray, ...values: unknown[]): SafeHtml {
  let out = strings[0] ?? ''
  values.forEach((value, index) => {
    out += render(value) + (strings[index + 1] ?? '')
  })
  return new SafeHtml(out)
}
