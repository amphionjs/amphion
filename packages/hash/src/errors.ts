import { Exception } from '@amphion/core'

// The errors @amphion/hash throws. Messages never contain a password or a hash.

/** bcrypt reads only the first 72 bytes of a password, so a longer one is refused. */
export class PasswordTooLongException extends Exception {
  static override code: string | undefined = 'E_PASSWORD_TOO_LONG'
  static override help: string | undefined =
    'bcrypt ignores everything after 72 bytes. Limit the password length in validation, or use the argon2id driver.'
}

/** `config/hashing.ts` names a driver that does not exist. */
export class UnknownHashDriverException extends Exception {
  static override code: string | undefined = 'E_UNKNOWN_HASH_DRIVER'
  static override help: string | undefined =
    'Set `driver` in config/hashing.ts to argon2id, bcrypt or scrypt, or register the driver with Hash.extend().'
}

/** The `Hash` facade was used before `HashServiceProvider` was registered. */
export class HashNotRegisteredException extends Exception {
  static override code: string | undefined = 'E_HASH_NOT_REGISTERED'
  static override help: string | undefined =
    'Add HashServiceProvider from @amphion/hash to bootstrap/providers.ts.'
}
