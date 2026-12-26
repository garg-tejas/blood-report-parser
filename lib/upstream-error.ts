/** Turns a model or OCR provider failure into a log line and a client message that carry no user data. */

import {
  GoogleGenerativeAIAbortError,
  GoogleGenerativeAIError,
  GoogleGenerativeAIFetchError,
  GoogleGenerativeAIResponseError,
} from "@google/generative-ai"
import { UpstreamError } from "./retry.ts"

export type UpstreamKind = "rate_limit" | "overload" | "timeout" | "network" | "blocked" | "rejected" | "internal"

const MAX_DETAIL_CHARS = 600

/** A provider message can echo parts of the request, so quoted text, long tokens and our keys are removed. */
function redact(message: string): string {
  let text = message
  for (const key of [process.env.GEMINI_API_KEY, process.env.ZAI_API_KEY]) {
    if (key) text = text.split(key).join("[key]")
  }
  return text
    .replace(/\s+/g, " ")
    .replace(/(["'`]).*?\1/g, "[quoted]")
    .replace(/["'`].*$/, "[quoted]")
    // A long run with a digit looks like a token or file data; quota metric names have no digit and stay.
    .replace(/AIza[\w-]+|(?=[A-Za-z+/_=-]*\d)[A-Za-z0-9+/_=-]{32,}/g, "[redacted]")
    .slice(0, MAX_DETAIL_CHARS)
}

function statusKind(status: number): UpstreamKind {
  if (status === 429) return "rate_limit"
  if (status === 408 || status === 504) return "timeout"
  if (status >= 500) return "overload"
  return "rejected"
}

interface UpstreamFailure {
  kind: UpstreamKind
  status?: number
  detail: string
}

export function describeError(error: unknown): UpstreamFailure {
  if (error instanceof GoogleGenerativeAIFetchError && error.status) {
    // The SDK's message is "... fetching from <url>: [503 Service Unavailable] <message> <details JSON>".
    const message = error.message.replace(/^[\s\S]*?\[\d{3}[^\]]*\]\s*/, "")
    const details = error.errorDetails?.length ? message.lastIndexOf(" [{") : -1
    return {
      kind: statusKind(error.status),
      status: error.status,
      detail: redact(details < 0 ? message : message.slice(0, details)),
    }
  }
  if (error instanceof UpstreamError) return { kind: statusKind(error.status), status: error.status, detail: "" }

  const name = error instanceof Error ? error.name : "unknown"
  if (error instanceof GoogleGenerativeAIAbortError || name === "AbortError" || name === "TimeoutError") {
    return { kind: "timeout", detail: "no reply in time" }
  }
  if (error instanceof GoogleGenerativeAIResponseError) return { kind: "blocked", detail: "reply withheld by the model" }
  // Other messages can quote their input (a JSON SyntaxError does), so only the class is kept.
  if (error instanceof GoogleGenerativeAIError || (error instanceof TypeError && error.message === "fetch failed")) {
    return { kind: "network", detail: "request got no response" }
  }
  return { kind: "internal", detail: name }
}

export function logLine(error: unknown): string {
  const { kind, status, detail } = describeError(error)
  return [kind, status && `status=${status}`, detail].filter(Boolean).join(" ")
}

const CLIENT_MESSAGES: Partial<Record<UpstreamKind, { message: string; status: number }>> = {
  rate_limit: { message: "The AI service has reached its usage limit. Please wait a few minutes and try again.", status: 429 },
  overload: { message: "The AI service is overloaded right now. Please try again in a few minutes.", status: 503 },
  timeout: { message: "The AI service took too long to reply. Please try again.", status: 504 },
}

export function clientFailure(error: unknown, fallback: string): { message: string; status: number } {
  return CLIENT_MESSAGES[describeError(error).kind] ?? { message: fallback, status: 500 }
}
