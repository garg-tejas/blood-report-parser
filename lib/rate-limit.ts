/** In-memory fixed-window limiter (per server instance). */

interface Bucket {
  count: number
  resetAt: number
}

const MAX_TRACKED = 5000
const buckets = new Map<string, Bucket>()

export function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): { allowed: boolean; retryAfter: number } {
  if (buckets.size >= MAX_TRACKED) {
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k)
  }

  const existing = buckets.get(key)
  const bucket = existing && existing.resetAt > now ? existing : { count: 0, resetAt: now + windowMs }
  buckets.set(key, bucket)

  if (bucket.count >= limit) return { allowed: false, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) }
  bucket.count++
  return { allowed: true, retryAfter: 0 }
}
