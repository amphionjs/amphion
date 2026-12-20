---
layout: home

hero:
  name: Amphion
  text: The Laravel experience for Node.js
  tagline: A TypeScript-first framework with a service container, an Eloquent-style ORM, the lyre CLI and secure defaults.
  actions:
    - theme: brand
      text: Introduction
      link: /guide/introduction
    - theme: alt
      text: GitHub
      link: https://github.com/amphionjs/amphion

features:
  - title: Feels like Laravel
    details: The same folder structure, naming and fluent APIs. If you know Laravel, you already know most of Amphion.
  - title: Type-safe end to end
    details: Routes, config, environment variables, validation output, model attributes and the props of your React pages are all typed.
  - title: Secure by default
    details: Escaped templates, CSRF protection, encrypted cookies, argon2id hashing and strict CORS. Turning a protection off is always an explicit opt-out.
  - title: No build step for the server
    details: Your app's .ts files run directly through Node.js's built-in type stripping, so restarts are instant. Only the React pages go through Vite, with hot updates.
---
