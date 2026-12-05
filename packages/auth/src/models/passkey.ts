import { Model } from '@amphion/orm'

/**
 * A passkey (a WebAuthn credential) of a user: its id and public key, the signature counter, and
 * how the browser can reach it. The private key never leaves the user's device.
 */
export class Passkey extends Model {
  static table = 'passkeys'
  static fillable: readonly string[] = [
    'name',
    'credential_id',
    'public_key',
    'counter',
    'transports',
    'backed_up',
  ]
  static hidden: readonly string[] = ['public_key']
  static casts = {
    counter: 'int',
    transports: 'json',
    backed_up: 'boolean',
    last_used_at: 'datetime',
  } as const

  declare id: number
  /** The owner's model (its morph class) and id, so one model's passkey never logs in another. */
  declare owner_type: string
  declare owner_id: number | string
  /** A name the user chose, such as "MacBook". */
  declare name: string
  /** The credential id, base64url. */
  declare credential_id: string
  /** The COSE public key, base64url. */
  declare public_key: string
  declare counter: number
  declare transports: string[] | null
  /** True when the passkey is synced (backed up) by the user's platform. */
  declare backed_up: boolean
  declare last_used_at: Temporal.Instant | null
  declare created_at: Temporal.Instant | null
  declare updated_at: Temporal.Instant | null
}
