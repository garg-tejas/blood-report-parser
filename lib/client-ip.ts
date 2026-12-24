import { positiveInt } from "./env.ts"

/**
 * The client address for rate limits and lockouts. Each proxy appends the address it saw to
 * X-Forwarded-For, so only the entries our own proxies added can be trusted: count from the right.
 * Reading the first entry instead would let a caller pick a new address, and a new limit, per request.
 */
export function getClientIp(request: { headers: Headers }): string {
  const hops = positiveInt(process.env.TRUSTED_PROXY_HOPS, 1)
  const chain = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
  return chain.at(-hops) ?? chain[0] ?? "unknown"
}
