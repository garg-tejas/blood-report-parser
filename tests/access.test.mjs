import assert from "node:assert/strict"
import test from "node:test"
import { MAX_UPLOAD_BYTES, sniffMime } from "../lib/upload.ts"
import { checkOcrPassphrase, constantTimeEqual } from "../lib/ocr-access.ts"
import { consumeRateLimit } from "../lib/rate-limit.ts"

const bytes = (...values) => Uint8Array.from([...values, 0, 0, 0, 0, 0, 0, 0, 0])

test("sniffMime identifies PDF, PNG and JPEG by content", () => {
  assert.equal(sniffMime(bytes(0x25, 0x50, 0x44, 0x46, 0x2d)), "application/pdf")
  assert.equal(sniffMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), "image/png")
  assert.equal(sniffMime(bytes(0xff, 0xd8, 0xff, 0xe0)), "image/jpeg")
})

test("sniffMime rejects everything else, whatever the filename says", () => {
  assert.equal(sniffMime(new TextEncoder().encode("<svg onload=alert(1)>")), null)
  assert.equal(sniffMime(new TextEncoder().encode("MZ executable")), null)
  assert.equal(sniffMime(new Uint8Array()), null)
  assert.ok(MAX_UPLOAD_BYTES === 4 * 1024 * 1024)
})

test("constantTimeEqual compares equal-length digests regardless of input length", () => {
  assert.equal(constantTimeEqual("secret", "secret"), true)
  assert.equal(constantTimeEqual("secret", "secreT"), false)
  assert.equal(constantTimeEqual("a", "a much longer value"), false)
})

test("OCR passphrase: success, lockout after a miss, and recovery", () => {
  process.env.OCR_PASSPHRASE = "open-sesame"
  const ip = `ip-${Math.random()}`
  const t0 = 1_000_000

  assert.deepEqual(checkOcrPassphrase(ip, "nope", t0), { ok: false, reason: "invalid", retryAfter: 60 })

  const locked = checkOcrPassphrase(ip, "open-sesame", t0 + 10_000)
  assert.equal(locked.ok, false)
  assert.equal(locked.reason, "cooldown")
  assert.equal(locked.retryAfter, 50)

  assert.deepEqual(checkOcrPassphrase(ip, "open-sesame", t0 + 61_000), { ok: true })
  assert.deepEqual(checkOcrPassphrase(ip, "open-sesame", t0 + 62_000), { ok: true })
})

test("OCR passphrase: other clients are unaffected by a lockout", () => {
  process.env.OCR_PASSPHRASE = "open-sesame"
  checkOcrPassphrase("attacker", "bad", 5)
  assert.deepEqual(checkOcrPassphrase("friend", "open-sesame", 6), { ok: true })
})

test("OCR passphrase: unconfigured server never grants access", () => {
  delete process.env.OCR_PASSPHRASE
  assert.equal(checkOcrPassphrase("x", "", 1).reason, "unconfigured")
  assert.equal(checkOcrPassphrase("x", "anything", 1).ok, false)
})

test("rate limiter enforces the window and then resets", () => {
  const key = `k-${Math.random()}`
  assert.equal(consumeRateLimit(key, 2, 1000, 0).allowed, true)
  assert.equal(consumeRateLimit(key, 2, 1000, 1).allowed, true)
  const blocked = consumeRateLimit(key, 2, 1000, 2)
  assert.equal(blocked.allowed, false)
  assert.equal(blocked.retryAfter, 1)
  assert.equal(consumeRateLimit(key, 2, 1000, 1001).allowed, true)
})
