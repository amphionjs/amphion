# @amphion/encryption: rules for agents

The encrypter and message verifier that cookies, signed URLs and sessions rely on. The repository-wide rules in the root `AGENTS.md` apply; these add to them.

1. **Only `node:crypto`.** No crypto dependency, no hand-written primitive. This package only combines Node's AES-256-GCM, HMAC-SHA256 and HKDF.
2. **Never use `APP_KEY` directly.** Derive a subkey per use with `deriveKeys()` (HKDF, one `info` label per use). A new use gets a new label.
3. **Keep GCM's guards.** A random 12-byte IV per call, `authTagLength: 16` on both cipher and decipher, and the tag length checked before decrypting (a truncated tag is easier to forge).
4. **Purpose is authenticated.** For the encrypter it is part of the AAD; for the verifier it is inside the signed data. Never move it outside what the tag or MAC covers.
5. **Constant-time checks.** Compare MACs with `timingSafeEqual` after a length check, and check every key in the ring rather than stopping at the first match.
6. **Changing the payload format breaks every cookie and link in the field.** Do it only with a version marker and a decrypt path for the old format.
7. **No key, payload or plaintext in an error message.** Name the variable (`APP_PREVIOUS_KEYS[1]`), never its value.
