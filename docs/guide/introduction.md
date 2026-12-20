# Introduction

Amphion is a TypeScript-first Node.js framework with the developer experience of Laravel: a service container, service providers, an Eloquent-style ORM, Artisan-style commands (the `lyre` CLI), queues, events, mail and more.

::: warning Alpha
Amphion is in early development. v0.5 covers the core kernel, the HTTP layer, the `lyre` CLI, the database, the ORM, security (sessions, authentication and authorization), Amphion's own validator and development error page, and the frontend: React pages through Inertia, Vite and translations. The APIs in the README that are not built yet (queues, mail...) are the target design.
:::

## Requirements

- Node.js 24 LTS or newer
- pnpm, npm or yarn

## Roadmap

| Release | Scope | Status |
| --- | --- | --- |
| v0.1 | Core kernel, HTTP layer, CLI | Released |
| v0.2 | Database, migrations and the ORM | Released |
| v0.3 | Security, sessions and authentication | Released |
| v0.4 | Amphion's own validator and development error page | Released |
| v0.5 | Frontend: Inertia and React, Vite, localization | Released |
| v0.6 | Events, Redis, cache, queues, scheduler, logging | Next |
| v0.7 | Mail, notifications, file storage, HTTP client | Planned |
| v0.8 | Testing toolkit, realtime, developer experience, AI tooling, Docker environment | Planned |
| v0.9 public beta | Installer with starter kits, full documentation | Planned |
| v1.0 | Stable release, after the public beta | Planned |

Releases up to v0.8 are alpha: any of them may change APIs. The public beta is feature-complete for 1.0, and only fixes follow it.
