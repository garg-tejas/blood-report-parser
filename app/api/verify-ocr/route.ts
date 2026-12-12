import { NextResponse, type NextRequest } from "next/server"
import { checkOcrPassphrase } from "@/lib/ocr-access"
import { getClientIp } from "@/lib/client-ip"

export const runtime = "nodejs"

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null)
    const passphrase = body?.passphrase
    if (typeof passphrase !== "string" || !passphrase.trim()) {
      return NextResponse.json({ error: "Passphrase is required" }, { status: 400 })
    }

    const access = checkOcrPassphrase(getClientIp(request), passphrase)
    if (access.ok) return NextResponse.json({ valid: true })

    if (access.reason === "unconfigured") {
      return NextResponse.json({ error: "OCR passphrase is not configured on the server" }, { status: 500 })
    }
    return NextResponse.json(
      { valid: false, retryAfter: access.retryAfter },
      { status: access.reason === "cooldown" ? 429 : 401, headers: { "Retry-After": String(access.retryAfter) } },
    )
  } catch (error) {
    console.error("[verify-ocr] failed:", error instanceof Error ? error.name : "unknown")
    return NextResponse.json({ error: "Failed to verify passphrase" }, { status: 500 })
  }
}
