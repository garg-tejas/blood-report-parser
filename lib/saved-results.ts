/** The browser-side copy of the last result, kept for 24 hours from the analysis. */

import { normaliseTest, summarise, type AnalysisResult } from "./extraction.ts"

const STORAGE_KEY = "bloodparser_results"
const TTL_MS = 24 * 60 * 60 * 1000

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">

/** Saves once per analysis; reopening the page must not restart the 24 hours. */
export function saveResult(store: Store, data: AnalysisResult, now = Date.now()): void {
  store.setItem(STORAGE_KEY, JSON.stringify({ ...data, _savedAt: now }))
}

/** The saved result, re-validated, or null (and cleared) when it is stale or malformed. */
export function loadResult(store: Store, now = Date.now()): AnalysisResult | null {
  const raw = store.getItem(STORAGE_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    const age = now - parsed._savedAt
    if (age >= 0 && age < TTL_MS && Array.isArray(parsed.tests)) {
      const tests = parsed.tests.map(normaliseTest).filter((t: unknown) => t !== null)
      if (tests.length > 0) {
        const names = Array.isArray(parsed.skipped_names) ? parsed.skipped_names.filter((n: unknown) => typeof n === "string") : []
        return { tests, summary: summarise(tests), skipped: Number(parsed.skipped) || 0, skipped_names: names }
      }
    }
  } catch {
    // Fall through to clearing the unreadable entry.
  }
  store.removeItem(STORAGE_KEY)
  return null
}

export function clearResult(store: Store): void {
  store.removeItem(STORAGE_KEY)
}
