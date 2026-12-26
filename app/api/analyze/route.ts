import { type NextRequest, NextResponse } from "next/server"
import { runGlmOcr } from "@/lib/glm-ocr"
import { extractFromFile, extractFromText, isGeminiConfigured } from "@/lib/gemini"
import { ExtractionError, UNREADABLE_MESSAGE, parseExtraction } from "@/lib/extraction"
import { MAX_UPLOAD_BYTES, sniffMime } from "@/lib/upload"
import { checkOcrPassphrase } from "@/lib/ocr-access"
import { consumeRateLimit } from "@/lib/rate-limit"
import { getClientIp } from "@/lib/client-ip"
import { positiveInt } from "@/lib/env"
import { clientFailure, logLine } from "@/lib/upstream-error"

const RATE_LIMIT = positiveInt(process.env.ANALYZE_RATE_LIMIT, 10)
const RATE_WINDOW_MS = 60_000
/** Room for multipart boundaries and the small fields around the file. */
const MAX_BODY_BYTES = MAX_UPLOAD_BYTES + 16 * 1024
/** Leaves time to answer before the platform stops the function at maxDuration. */
const BUDGET_MS = 55_000

export const runtime = "nodejs"
export const maxDuration = 60

const fail = (error: string, status: number, headers?: Record<string, string>) =>
  NextResponse.json({ error }, { status, headers })

export async function POST(request: NextRequest) {
  const deadline = Date.now() + BUDGET_MS
  try {
    if (!isGeminiConfigured()) return fail("The analysis service is not configured.", 500)

    const ip = getClientIp(request)
    const limit = consumeRateLimit(`analyze:${ip}`, RATE_LIMIT, RATE_WINDOW_MS)
    if (!limit.allowed) {
      return fail("Too many requests. Please wait before trying again.", 429, {
        "Retry-After": String(limit.retryAfter),
      })
    }

    // Refuse an oversized body before buffering it.
    if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) {
      return fail("File too large. Maximum size is 4MB", 413)
    }

    const formData = await request.formData().catch(() => null)
    const file = formData?.get("file")
    if (!(file instanceof File)) return fail("No file provided", 400)
    if (file.size > MAX_UPLOAD_BYTES) return fail("File too large. Maximum size is 4MB", 413)

    const buffer = Buffer.from(await file.arrayBuffer())
    const mimeType = sniffMime(buffer)
    if (!mimeType) return fail("Unsupported file. Upload a PDF, PNG or JPEG.", 415)
    const base64 = buffer.toString("base64")

    let responseText: string

    if (formData?.get("ocrEnabled") === "true") {
      // A missing passphrase is refused, not quietly sent down the other path.
      const passphrase = formData.get("passphrase")
      if (typeof passphrase !== "string" || !passphrase) return fail("Invalid OCR passphrase", 403)

      const access = checkOcrPassphrase(ip, passphrase)
      if (!access.ok) {
        if (access.reason === "unconfigured") return fail("OCR mode is not configured on the server.", 500)
        const status = access.reason === "cooldown" ? 429 : 403
        return fail(
          access.reason === "cooldown" ? "Too many attempts. Please wait." : "Invalid OCR passphrase",
          status,
          { "Retry-After": String(access.retryAfter) },
        )
      }

      const markdown = await runGlmOcr({ base64, mimeType, deadline })
      if (!markdown) return fail(UNREADABLE_MESSAGE, 422)
      responseText = await extractFromText(markdown, deadline)
    } else {
      responseText = await extractFromFile(base64, mimeType, deadline)
    }

    return NextResponse.json(parseExtraction(responseText))
  } catch (error) {
    if (error instanceof ExtractionError) return fail(error.message, 422)
    // Report contents are medical data: the log line carries the failure class and a redacted provider message.
    console.error("[analyze] failed:", logLine(error))
    const { message, status } = clientFailure(error, "Failed to analyze the file. Please try again.")
    return fail(message, status)
  }
}
