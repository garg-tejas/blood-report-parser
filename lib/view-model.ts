/** What the results screen, the assistant and the exports show; derived from validated rows only. */

import { parseRange, parseValue, type BloodTest } from "./extraction.ts"

/** An in-range value within this share of the range width of a limit is shown as borderline. */
const BORDERLINE_MARGIN = 0.025

export interface ViewTest {
  id: string
  name: string
  /** The value exactly as reported. */
  value: string
  numericValue: number | null
  unit: string
  range: { min: number | null; max: number | null } | null
  rangeText: string
  status: "normal" | "borderline" | "abnormal"
  direction: "high" | "low" | null
  critical: "low" | "high" | null
  /** False when the status is the source's own label rather than computed from the range. */
  verified: boolean
  category: string
}

function isBorderline(value: number, min: number | null, max: number | null): boolean {
  if (min !== null && max !== null) {
    const margin = (max - min) * BORDERLINE_MARGIN
    // Zero is the floor of a count, not a limit a patient can be close to.
    return (min !== 0 && value - min <= margin) || max - value <= margin
  }
  const limit = max ?? min
  return limit !== null && limit !== 0 && Math.abs(value - limit) <= Math.abs(limit) * BORDERLINE_MARGIN
}

export function toViewTests(tests: BloodTest[]): ViewTest[] {
  return tests.map((test, idx) => {
    const range = parseRange(test.normal_range)
    const numericValue = parseValue(test.value)
    const direction = test.status === "High" ? "high" : test.status === "Low" ? "low" : null
    const borderline =
      !direction && range !== null && numericValue !== null && isBorderline(numericValue, range.min, range.max)
    return {
      id: `test-${idx}`,
      name: test.test_name,
      value: test.value,
      numericValue,
      unit: test.unit,
      range: range && { min: range.min, max: range.max },
      rangeText: test.normal_range,
      status: direction ? "abnormal" : borderline ? "borderline" : "normal",
      direction,
      critical: test.critical ?? null,
      verified: test.status_source !== "reported",
      category: test.category || "Other",
    }
  })
}

export interface Stats {
  total: number
  normal: number
  borderline: number
  abnormal: number
  critical: number
  score: number
  label: "Excellent" | "Good" | "Needs Attention"
}

export function healthStats(tests: ViewTest[]): Stats {
  const count = (status: ViewTest["status"]) => tests.filter((t) => t.status === status).length
  const total = tests.length
  const normal = count("normal")
  const borderline = count("borderline")
  const abnormal = count("abnormal")
  const critical = tests.filter((t) => t.critical).length
  const raw = total > 0 ? ((total - abnormal * 1.5 - borderline * 0.5) / total) * 100 : 100
  const score = Math.max(0, Math.min(100, Math.round(raw)))
  // One dangerous potassium among thirty normal results must not read as "Excellent".
  const label = critical > 0 || score < 60 ? "Needs Attention" : score >= 80 ? "Excellent" : "Good"
  return { total, normal, borderline, abnormal, critical, score, label }
}

/** Percent positions for the range bar; null when there is no numeric value and range to draw. */
export function rangeGeometry(test: ViewTest): { start: number; width: number; marker: number } | null {
  const { range, numericValue: value } = test
  if (!range || value === null) return null
  const { min, max } = range

  // Scale so the known limits sit away from the edges; an open side runs to the edge.
  const span = min !== null && max !== null ? max - min || Math.abs(max) || 1 : Math.abs((max ?? min) as number) || 1
  const lo = min !== null ? min - span * 0.4 : (max as number) - span
  const hi = max !== null ? max + span * 0.4 : (min as number) + span
  const pct = (n: number) => Math.max(0, Math.min(100, ((n - lo) / (hi - lo)) * 100))

  const start = min === null ? 0 : pct(min)
  const end = max === null ? 100 : pct(max)
  return { start, width: end - start, marker: pct(value) }
}

/** Compact plain-text context for the assistant: every row, plus what the user is looking at. */
export function buildChatContext(tests: BloodTest[], skippedNames: string[] = [], selected?: ViewTest | null): string {
  const lines = tests.map((t) => {
    const range = t.normal_range ? `, reference ${t.normal_range}` : ""
    const critical = t.critical ? `, critically ${t.critical}` : ""
    return `- ${t.test_name}: ${[t.value, t.unit].filter(Boolean).join(" ")} (${t.status}${critical}${range})`
  })
  if (skippedNames.length > 0) lines.push(`Rows that could not be read: ${skippedNames.join("; ")}`)
  if (selected) lines.push(`Currently viewing: ${selected.name}`)
  return lines.join("\n")
}
