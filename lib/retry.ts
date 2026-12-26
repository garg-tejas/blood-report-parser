/** Exponential backoff for upstream model calls, bounded by a deadline so retries never outlive the request. */

const DELAYS_MS = [1000, 2000, 4000]

export class UpstreamError extends Error {
  readonly status: number
  constructor(status: number) {
    super(`Upstream returned ${status}`)
    this.name = "UpstreamError"
    this.status = status
  }
}

function isRetryable(error: unknown): boolean {
  const { status, response } = (error ?? {}) as { status?: unknown; response?: unknown }
  if (typeof status === "number") return status === 429 || status >= 500
  // An error that carries a response is an answer we cannot use, such as a safety block: asking again gives the same one.
  // With neither, the request never got a response: a network failure or a timeout.
  return response === undefined
}

interface RetryOptions {
  deadline: number
  sleep?: (ms: number) => Promise<unknown>
  now?: () => number
  onRetry?: (error: unknown) => void
}

export async function withRetry<T>(
  attempt: () => Promise<T>,
  { deadline, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = Date.now, onRetry }: RetryOptions,
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await attempt()
    } catch (error) {
      const delay = DELAYS_MS[i]
      if (delay === undefined || !isRetryable(error) || now() + delay >= deadline) throw error
      onRetry?.(error)
      await sleep(delay)
    }
  }
}
