import { defineConfig } from 'vitepress'

export default defineConfig({
  title: 'Amphion',
  description: 'A TypeScript-first Node.js framework with the developer experience of Laravel.',
  cleanUrls: true,
  lastUpdated: true,
  themeConfig: {
    nav: [
      { text: 'Guide', link: '/guide/introduction' },
      { text: 'Contributing', link: '/contributing/development' },
    ],
    sidebar: [
      {
        text: 'Guide',
        items: [{ text: 'Introduction', link: '/guide/introduction' }],
      },
      {
        text: 'The basics',
        items: [
          { text: 'Application and providers', link: '/guide/providers' },
          { text: 'Service container', link: '/guide/container' },
          { text: 'Configuration', link: '/guide/configuration' },
          { text: 'Exceptions', link: '/guide/errors' },
        ],
      },
      {
        text: 'The HTTP layer',
        items: [
          { text: 'Routing', link: '/guide/routing' },
          { text: 'Middleware', link: '/guide/middleware' },
          { text: 'Controllers', link: '/guide/controllers' },
          { text: 'Requests', link: '/guide/requests' },
          { text: 'Responses', link: '/guide/responses' },
          { text: 'URL generation', link: '/guide/urls' },
          { text: 'Validation', link: '/guide/validation' },
          { text: 'Error handling', link: '/guide/error-handling' },
        ],
      },
      {
        text: 'Frontend',
        items: [
          { text: 'Inertia and React', link: '/guide/frontend' },
          { text: 'Vite', link: '/guide/vite' },
          { text: 'Localization', link: '/guide/localization' },
        ],
      },
      {
        text: 'The console',
        items: [
          { text: 'The lyre console', link: '/guide/console' },
          { text: 'Generators', link: '/guide/generators' },
          { text: 'Tinker', link: '/guide/tinker' },
        ],
      },
      {
        text: 'Database',
        items: [
          { text: 'Getting started', link: '/guide/database' },
          { text: 'Query builder', link: '/guide/queries' },
          { text: 'Pagination', link: '/guide/pagination' },
          { text: 'Migrations', link: '/guide/migrations' },
          { text: 'Seeding', link: '/guide/seeding' },
        ],
      },
      {
        text: 'Eloquent ORM',
        items: [
          { text: 'Getting started', link: '/guide/eloquent' },
          { text: 'Relationships', link: '/guide/eloquent-relationships' },
          { text: 'Casts and accessors', link: '/guide/eloquent-mutators' },
          { text: 'Serialization and API resources', link: '/guide/eloquent-serialization' },
          { text: 'Factories', link: '/guide/eloquent-factories' },
        ],
      },
      {
        text: 'Security',
        items: [
          { text: 'Security defaults', link: '/guide/security' },
          { text: 'Encryption', link: '/guide/encryption' },
          { text: 'Hashing', link: '/guide/hashing' },
          { text: 'Sessions', link: '/guide/session' },
          { text: 'CSRF protection', link: '/guide/csrf' },
          { text: 'Authentication', link: '/guide/authentication' },
          { text: 'API tokens', link: '/guide/api-tokens' },
          { text: 'Password reset', link: '/guide/password-reset' },
          { text: 'Email verification', link: '/guide/email-verification' },
          { text: 'Two-factor authentication', link: '/guide/two-factor' },
          { text: 'Passkeys', link: '/guide/passkeys' },
          { text: 'Social login', link: '/guide/socialite' },
          { text: 'Authorization', link: '/guide/authorization' },
          { text: 'Rate limiting', link: '/guide/rate-limiting' },
          { text: 'CORS and security headers', link: '/guide/security-headers' },
        ],
      },
      {
        text: 'Helpers',
        items: [
          { text: 'Strings and arrays', link: '/guide/helpers' },
          { text: 'Collections', link: '/guide/collections' },
        ],
      },
      {
        text: 'Contributing',
        items: [
          { text: 'Development setup', link: '/contributing/development' },
          { text: 'Dependency policy', link: '/contributing/dependency-policy' },
          { text: 'Releasing', link: '/contributing/releasing' },
        ],
      },
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/amphionjs/amphion' }],
    editLink: {
      pattern: 'https://github.com/amphionjs/amphion/edit/master/docs/:path',
    },
    search: { provider: 'local' },
  },
})
