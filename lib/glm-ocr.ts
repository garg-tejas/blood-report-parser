import "server-only"
import { UpstreamError, withRetry } from "./retry.ts"

const ZAI_LAYOUT_PARSING_URL = "https://api.z.ai/api/paas/v4/layout_parsing"
const ZAI_MODEL_NAME = "glm-ocr"
const TIMEOUT_MS = 30_000

interface GlmOcrParams {
  base64: string
  mimeType: string
  /** Epoch milliseconds after which no further attempt is started. */
  deadline: number
}

/**
 * Layout-parses a report into markdown. Errors carry only a status: the provider's response body
 * can quote the report, so it is never logged or attached to an error.
 */
export async function runGlmOcr({ base64, mimeType, deadline }: GlmOcrParams): Promise<string> {
  const key = process.env.ZAI_API_KEY
  if (!key) throw new Error("ZAI_API_KEY is not set")

  return withRetry(
    async () => {
      const response = await fetch(ZAI_LAYOUT_PARSING_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: ZAI_MODEL_NAME, file: `data:${mimeType};base64,${base64}` }),
        signal: AbortSignal.timeout(Math.max(1, Math.min(TIMEOUT_MS, deadline - Date.now()))),
      })
      if (!response.ok) throw new UpstreamError(response.status)
      const data = (await response.json()) as { md_results?: unknown }
      return typeof data.md_results === "string" ? data.md_results.trim() : ""
    },
    { deadline },
  )
}
