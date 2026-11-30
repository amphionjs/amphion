import { BlockList, isIP } from 'node:net'

/**
 * Which proxies to trust for `X-Forwarded-*` headers:
 *
 * - `false` (the default): trust none. `ip()` is the socket address.
 * - `true`: trust every hop. Only safe when the app is reachable through the proxy alone.
 * - a number: trust that many hops in front of the app (`1` for one load balancer).
 * - addresses and subnets, as a list or a comma-separated string: `['10.0.0.0/8', 'loopback']`.
 *   The keywords `loopback`, `private` and `linklocal` stand for the usual ranges.
 */
export type TrustProxy = boolean | number | string | readonly string[]

/** Decides whether the address at a hop (0 = the socket) is a trusted proxy. */
export type TrustFunction = (address: string, hop: number) => boolean

const KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  loopback: ['127.0.0.0/8', '::1/128'],
  private: ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', 'fc00::/7'],
  linklocal: ['169.254.0.0/16', 'fe80::/10'],
}

/** Removes the IPv6 prefix Node puts on IPv4 addresses (`::ffff:127.0.0.1`). */
export function normalizeAddress(address: string | undefined): string {
  if (!address) return ''
  return address.startsWith('::ffff:') && isIP(address.slice(7)) === 4 ? address.slice(7) : address
}

/** Compiles a {@link TrustProxy} setting into a fast check. */
export function compileTrust(setting: TrustProxy): TrustFunction {
  if (setting === true) return () => true
  if (setting === false) return () => false
  if (typeof setting === 'number') return (_address, hop) => hop < setting
  const entries = typeof setting === 'string' ? setting.split(',') : setting
  const list = new BlockList()
  for (const raw of entries) {
    const entry = raw.trim()
    if (entry === '') continue
    for (const range of KEYWORDS[entry] ?? [entry]) addRange(list, range)
  }
  return (address) => {
    const family = isIP(address)
    return family !== 0 && list.check(address, family === 6 ? 'ipv6' : 'ipv4')
  }
}

function addRange(list: BlockList, range: string): void {
  const [address = '', prefix] = range.split('/')
  const family = isIP(address)
  if (family === 0) {
    throw new TypeError(
      `"${range}" in http.trustProxy is not an IP address, a subnet or one of loopback, private, linklocal.`,
    )
  }
  const type = family === 6 ? 'ipv6' : 'ipv4'
  if (prefix === undefined) list.addAddress(address, type)
  else list.addSubnet(address, Number(prefix), type)
}

/**
 * Every address from the socket outwards: `[socket, ...X-Forwarded-For from right to left]`,
 * stopping after the first address that is not a trusted proxy.
 */
export function forwardedChain(
  socketAddress: string,
  forwardedFor: string | undefined,
  trust: TrustFunction,
): string[] {
  const chain = [socketAddress]
  if (!forwardedFor || !trust(socketAddress, 0)) return chain
  const forwarded = forwardedFor.split(',')
  for (let index = forwarded.length - 1; index >= 0; index--) {
    const address = normalizeAddress((forwarded[index] as string).trim())
    if (address === '') break
    chain.push(address)
    if (!trust(address, chain.length - 1)) break
  }
  return chain
}
