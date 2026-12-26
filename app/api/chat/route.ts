import { type NextRequest, NextResponse } from "next/server"
import { answerQuestion, isGeminiConfigured } from "@/lib/gemini"
import { buildChatPrompt, type ChatTurn } from "@/lib/prompts"
import { consumeRateLimit } from "@/lib/rate-limit"
import { getClientIp } from "@/lib/client-ip"
import { positiveInt } from "@/lib/env"
import { clientFailure, logLine } from "@/lib/upstream-error"

const MAX_MESSAGE_CHARS = 2000
const MAX_CONTEXT_CHARS = 20000
const MAX_TURNS = 6
const MAX_TURN_CHARS = 2000
const RATE_LIMIT = positiveInt(process.env.CHAT_RATE_LIMIT, 30)
const BUDGET_MS = 55_000

export const runtime = "nodejs"
export const maxDuration = 60

const fail = (error: string, status: number, headers?: Record<string, string>) =>
  NextResponse.json({ error }, { status, headers })

/** The last few well-formed turns, each bounded. */
function parseHistory(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((t): t is ChatTurn => (t?.role === "user" || t?.role === "assistant") && typeof t?.content === "string")
    .slice(-MAX_TURNS)
    .map(({ role, content }) => ({ role, content: content.slice(0, MAX_TURN_CHARS) }))
}

export async function POST(request: NextRequest) {
  try {
    if (!isGeminiConfigured()) return fail("The chat service is not configured.", 500)

    const limit = consumeRateLimit(`chat:${getClientIp(request)}`, RATE_LIMIT, 60_000)
    if (!limit.allowed) {
      return fail("Too many requests. Please wait before trying again.", 429, {
        "Retry-After": String(limit.retryAfter),
      })
    }

    const body = await request.json().catch(() => null)
    const message = typeof body?.message === "string" ? body.message.trim() : ""
    const context = typeof body?.context === "string" ? body.context.trim() : ""

    if (!message) return fail("No message provided", 400)
    if (message.length > MAX_MESSAGE_CHARS) return fail("Message is too long", 413)
    if (context.length > MAX_CONTEXT_CHARS) return fail("Context is too large", 413)

    const prompt = buildChatPrompt(message, context, parseHistory(body?.history))
    return NextResponse.json({ response: await answerQuestion(prompt, Date.now() + BUDGET_MS) })
  } catch (error) {
    console.error("[chat] failed:", logLine(error))
    const { message, status } = clientFailure(error, "Failed to generate response. Please try again.")
    return fail(message, status)
  }
}
