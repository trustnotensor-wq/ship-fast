import { isIP } from 'node:net'

/**
 * Connection-level client IP for routing decisions (payment gateway).
 *
 * Unlike `getClientIp` (rate-limit identity, header based), this never lets a
 * caller choose its own address:
 *
 *   1. The peer is the TCP socket address of the connection. The runtime
 *      (Nitro on srvx) exposes it as `request.ip` / the node socket. It cannot
 *      be set by a client.
 *   2. A PUBLIC peer is the client itself. `X-Forwarded-For` / `X-Real-IP` sent
 *      on that connection are attacker-controlled and are ignored.
 *   3. A LOOPBACK or PRIVATE peer (127/8, 10/8, 172.16/12, 192.168/16, CGNAT,
 *      link-local, ::1, fc00::/7, fe80::/10) is the reverse proxy on the VPS
 *      (Dokploy/Traefik on the docker network), the only trusted hop. Only then
 *      is the forwarded chain read, from the RIGHT: Traefik appends the address
 *      it saw, so the rightmost non-private entry is the real client and any
 *      value to its left is client-supplied. Private entries are extra trusted
 *      hops and are skipped.
 *   4. Anything unparseable, missing or private-only resolves to `null`. The
 *      caller must treat `null` as "unknown", never guess.
 */

type PeerCarrier = {
  ip?: unknown
  runtime?: { node?: { req?: { socket?: { remoteAddress?: unknown } } } }
}

/** Normalise an address: strip `::ffff:` mapping, reject non-IPs. */
function normalizeAddress(value: unknown): string | null {
  if (typeof value !== 'string') return null
  let address = value.trim()
  if (address.toLowerCase().startsWith('::ffff:') && address.includes('.')) {
    address = address.slice(7)
  }
  return isIP(address) === 0 ? null : address.toLowerCase()
}

function isNonPublicIpv4(address: string): boolean {
  const [a = 0, b = 0] = address.split('.').map(Number)
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  )
}

function isNonPublicIpv6(address: string): boolean {
  if (address === '::' || address === '::1') return true
  const first = Number.parseInt(address.split(':')[0] || '0', 16)
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80
}

/** True for loopback, private, link-local, CGNAT and unspecified addresses. */
export function isNonPublicAddress(value: string): boolean {
  const address = normalizeAddress(value)
  if (!address) return true
  return isIP(address) === 4
    ? isNonPublicIpv4(address)
    : isNonPublicIpv6(address)
}

/**
 * The TCP peer of the request. The node socket is read first because srvx can
 * rewrite `request.ip` from `X-Forwarded-For` when `trustProxy` is set; Nitro
 * does not set it, but the socket address is immune either way.
 */
export function getPeerAddress(request: Request): string | null {
  const carrier = request as Request & PeerCarrier
  return (
    normalizeAddress(carrier.runtime?.node?.req?.socket?.remoteAddress) ??
    normalizeAddress(carrier.ip)
  )
}

export function resolveTrustedClientIp(request: Request): string | null {
  const peer = getPeerAddress(request)
  if (!peer) return null
  if (!isNonPublicAddress(peer)) return peer

  const forwardedFor = request.headers.get('x-forwarded-for')
  if (forwardedFor !== null) {
    const chain = forwardedFor.split(',').map((entry) => entry.trim())
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const entry = normalizeAddress(chain[index])
      if (!entry) return null
      if (!isNonPublicAddress(entry)) return entry
    }
    return null
  }

  const realIp = normalizeAddress(request.headers.get('x-real-ip'))
  return realIp && !isNonPublicAddress(realIp) ? realIp : null
}
