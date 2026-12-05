/**
 * The PHC string format (`$id$v=19$m=65536,t=4,p=1$salt$hash`), which argon2, PHP and other
 * frameworks use to store a hash with its algorithm and parameters. Salts and hashes are
 * base64 without padding.
 */
export interface PhcString {
  id: string
  version: number | undefined
  params: Record<string, number>
  salt: Buffer
  hash: Buffer
}

const PHC =
  /^\$([a-z0-9-]{1,32})(?:\$v=(\d+))?\$([a-z0-9]{1,32}=\d+(?:,[a-z0-9]{1,32}=\d+)*)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/

/** Parses a PHC string, or returns `undefined` when the value is not one. */
export function parsePhc(value: string): PhcString | undefined {
  const match = PHC.exec(value)
  if (match === null) return undefined
  const [, id, version, params, salt, hash] = match as unknown as [
    string,
    string,
    string | undefined,
    string,
    string,
    string,
  ]
  const parsed: Record<string, number> = {}
  for (const pair of params.split(',')) {
    const [name, number] = pair.split('=') as [string, string]
    parsed[name] = Number(number)
  }
  return {
    id,
    version: version === undefined ? undefined : Number(version),
    params: parsed,
    salt: Buffer.from(salt, 'base64'),
    hash: Buffer.from(hash, 'base64'),
  }
}

/** Formats a PHC string. */
export function formatPhc(phc: PhcString): string {
  const version = phc.version === undefined ? '' : `$v=${phc.version}`
  const params = Object.entries(phc.params)
    .map(([name, value]) => `${name}=${value}`)
    .join(',')
  return `$${phc.id}${version}$${params}$${unpadded(phc.salt)}$${unpadded(phc.hash)}`
}

function unpadded(buffer: Buffer): string {
  return buffer.toString('base64').replace(/=+$/, '')
}
