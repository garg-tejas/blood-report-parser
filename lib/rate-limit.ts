/** In-memory fixed-window limiter (per server instance), bounded in memory. */

interface Bucket {
  count: number
  resetAt: number
}

export const MAX_TRACKED = 5000
const buckets = new Map<string, Bucket>()

export function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): { allowed: boolean; retryAfter: number } {
  if (buckets.size >= MAX_TRACKED) {
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k)
    // Still full of live entries: drop the oldest so a flood of addresses cannot grow memory.
    const oldest = buckets.keys().next()
    if (buckets.size >= MAX_TRACKED && !oldest.done && !buckets.has(key)) buckets.delete(oldest.value)
  }

  const existing = buckets.get(key)
  const bucket = existing && existing.resetAt > now ? existing : { count: 0, resetAt: now + windowMs }
  buckets.set(key, bucket)

  if (bucket.count >= limit) return { allowed: false, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) }
  bucket.count++
  return { allowed: true, retryAfter: 0 }
}

export const trackedClients = () => buckets.size
