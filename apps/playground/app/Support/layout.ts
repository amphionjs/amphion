import type { HttpContext } from '@amphion/http'
import { csrfField, csrfToken } from '@amphion/session'
import { html, raw, type SafeHtml } from '#app/Support/html.ts'

/** The page around the content: navigation, the flashed status and the CSRF meta tag. */
export async function page(
  ctx: HttpContext,
  title: string,
  content: SafeHtml,
  options: { scripts?: readonly string[] } = {},
): Promise<string> {
  const user = await ctx.auth.user()
  const status = ctx.session.get<string | null>('status', null)
  const nav = user
    ? html`<a href="/dashboard">Dashboard</a> <a href="/user/security">Security</a>
        <form method="POST" action="/logout" class="inline">${raw(csrfField())}<button>Log out</button></form>`
    : html`<a href="/login">Log in</a> <a href="/register">Register</a>`
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="csrf-token" content="${csrfToken()}">
<title>${title} · Amphion Playground</title>
<link rel="stylesheet" href="/assets/app.css">
${(options.scripts ?? []).map((src) => html`<script src="${src}" defer></script>`)}
</head>
<body>
<header><a href="/" class="brand">Amphion Playground</a><nav>${nav}</nav></header>
<main>
<h1>${title}</h1>
${status ? html`<p class="status" role="status">${status}</p>` : ''}
${content}
</main>
</body>
</html>`.toString()
}

/** A labelled input with the old value (never for passwords) and its first error. */
export function field(
  ctx: HttpContext,
  name: string,
  label: string,
  options: { type?: string; autocomplete?: string; value?: string; required?: boolean } = {},
): SafeHtml {
  const type = options.type ?? 'text'
  const old = type === 'password' ? '' : (options.value ?? String(ctx.request.old(name, '') ?? ''))
  const error = ctx.session.errors().first(name)
  return html`<label>${label}
  <input type="${type}" name="${name}" value="${old}" ${options.autocomplete ? raw(`autocomplete="${options.autocomplete}"`) : ''} ${options.required === false ? '' : raw('required')}>
  ${error ? html`<span class="error">${error}</span>` : ''}
</label>`
}

/** A POST form with the CSRF field (and `_method` for PUT, PATCH or DELETE). */
export function form(action: string, content: SafeHtml, method = 'POST'): SafeHtml {
  const spoof =
    method === 'POST' ? '' : html`<input type="hidden" name="_method" value="${method}">`
  return html`<form method="POST" action="${action}">${raw(csrfField())}${spoof}${content}</form>`
}
