# @amphion/socialite: rules for agents

Social login. The repository-wide rules in the root `AGENTS.md` apply; these add to them.

1. **openid-client does the protocol.** Never parse or validate tokens here; build `Configuration`s (discovered for OpenID Connect, fixed for GitHub) and call its functions.
2. **Every login uses PKCE and a one-time state** kept in the session (`socialite.<name>`, pulled on the callback, 10 minutes). OpenID Connect providers also get a nonce. Never add a stateless mode that drops these.
3. **Plain http only for loopback providers** (`isLoopback`): pass `client.allowInsecureRequests` itself in `execute` for discovery, never for public hosts.
4. **Tests never use the network.** `test/fake-provider.ts` is a local OpenID Connect and GitHub-like provider; extend it for new drivers.
5. **`SocialiteUser.toJSON()` leaves out the tokens**, so a user returned as JSON or logged never leaks them.
