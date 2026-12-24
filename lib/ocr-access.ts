import crypto from "node:crypto"

const COOLDOWN_MS = 60_000
const MAX_TRACKED = 1000
const lastFailure = new Map<string, number>()

export function constantTimeEqual(a: string, b: string): boolean {
  const digest = (s: string) => crypto.createHash("sha256").update(s, "utf8").digest()
  return crypto.timingSafeEqual(digest(a), digest(b))
}

export type OcrAccess =
  | { ok: true }
  | { ok: false; reason: "unconfigured" | "invalid" | "cooldown"; retryAfter: number }

/** Checks the OCR passphrase; a wrong guess locks the client IP out for a minute. */
export function checkOcrPassphrase(ip: string, passphrase: string, now = Date.now()): OcrAccess {
  const secret = process.env.OCR_PASSPHRASE
  if (!secret) return { ok: false, reason: "unconfigured", retryAfter: 0 }

  const failedAt = lastFailure.get(ip)
  if (failedAt !== undefined && now - failedAt < COOLDOWN_MS) {
    return { ok: false, reason: "cooldown", retryAfter: Math.ceil((COOLDOWN_MS - (now - failedAt)) / 1000) }
  }

  if (constantTimeEqual(passphrase, secret)) {
    lastFailure.delete(ip)
    return { ok: true }
  }

  if (lastFailure.size >= MAX_TRACKED) {
    for (const [key, at] of lastFailure) if (now - at >= COOLDOWN_MS) lastFailure.delete(key)
    const oldest = lastFailure.keys().next()
    if (lastFailure.size >= MAX_TRACKED && !oldest.done) lastFailure.delete(oldest.value)
  }
  lastFailure.set(ip, now)
  return { ok: false, reason: "invalid", retryAfter: COOLDOWN_MS / 1000 }
}
