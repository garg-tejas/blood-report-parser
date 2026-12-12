/** Validation of model-extracted blood test rows; pure, no model or network dependency. */

export type TestStatus = "Normal" | "High" | "Low"

export interface BloodTest {
  test_name: string
  value: string
  unit: string
  normal_range: string
  status: TestStatus
  category: string
}

export const CATEGORIES = [
  "Complete Blood Count",
  "Metabolic Panel",
  "Lipid Profile",
  "Liver Function",
  "Kidney Function",
  "Thyroid Function",
  "Vitamins & Minerals",
  "Other",
] as const

export class ExtractionError extends Error {}

interface Range {
  min: number | null
  max: number | null
  minInclusive: boolean
  maxInclusive: boolean
}

const NUM = String.raw`(\d+(?:\.\d+)?)`

function cleanNumberText(text: string): string {
  return text
    .replace(/[–—−]/g, "-")
    .replace(/(\d),(\d{3})(?!\d)/g, "$1$2")
    .trim()
}

/** Parses "12-15", "12 to 15", "<5", "<=5", ">3", "≥3"; null when the text is not a usable range. */
export function parseRange(text: string): Range | null {
  const t = cleanNumberText(text)

  const between = t.match(new RegExp(`^${NUM}\\s*(?:-|to)\\s*${NUM}`, "i"))
  if (between) {
    const min = Number(between[1])
    const max = Number(between[2])
    return min <= max ? { min, max, minInclusive: true, maxInclusive: true } : null
  }

  const upper = t.match(new RegExp(`^(<=|≤|<|up to|less than)\\s*${NUM}`, "i"))
  if (upper) {
    const inclusive = /^(<=|≤|up to)/i.test(upper[1])
    return { min: null, max: Number(upper[2]), minInclusive: true, maxInclusive: inclusive }
  }

  const lower = t.match(new RegExp(`^(>=|≥|>|more than|greater than)\\s*${NUM}`, "i"))
  if (lower) {
    const inclusive = /^(>=|≥)/.test(lower[1])
    return { min: Number(lower[2]), max: null, minInclusive: inclusive, maxInclusive: true }
  }

  return null
}

/** High/Low/Normal from a plain numeric value and its range; null when it cannot be decided. */
export function computeStatus(value: string, normalRange: string): TestStatus | null {
  const cleaned = cleanNumberText(value)
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null
  const range = parseRange(normalRange)
  if (!range) return null

  const n = Number(cleaned)
  if (range.min !== null && (range.minInclusive ? n < range.min : n <= range.min)) return "Low"
  if (range.max !== null && (range.maxInclusive ? n > range.max : n >= range.max)) return "High"
  return "Normal"
}

function text(value: unknown, limit: number): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  return typeof value === "string" ? value.trim().slice(0, limit) : ""
}

function modelStatus(value: unknown): TestStatus | null {
  const s = typeof value === "string" ? value.trim().toLowerCase() : ""
  if (s === "normal") return "Normal"
  if (s === "high") return "High"
  if (s === "low") return "Low"
  return null
}

/**
 * One validated row, or null when it lacks a name, a value, or any trustworthy status.
 * A status computed from the value and reference range takes precedence over the model's label.
 */
export function normaliseTest(raw: unknown): BloodTest | null {
  if (typeof raw !== "object" || raw === null) return null
  const row = raw as Record<string, unknown>

  const test_name = text(row.test_name, 120)
  const value = text(row.value, 40)
  if (!test_name || !value) return null

  const normal_range = text(row.normal_range, 60)
  const status = computeStatus(value, normal_range) ?? modelStatus(row.status)
  if (!status) return null

  const category = text(row.category, 60)
  return {
    test_name,
    value,
    unit: text(row.unit, 30),
    normal_range,
    status,
    category: (CATEGORIES as readonly string[]).includes(category) ? category : "Other",
  }
}

/** First balanced top-level JSON object or array in `raw`, tolerating fences and surrounding prose. */
export function extractJson(raw: string): unknown {
  const start = raw.search(/[{[]/)
  if (start < 0) throw new ExtractionError("No JSON found in model output")

  const open = raw[start]
  const close = open === "{" ? "}" : "]"
  let depth = 0
  let inString = false
  let escaped = false

  for (let i = start; i < raw.length; i++) {
    const ch = raw[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === "\\") escaped = true
      else if (ch === '"') inString = false
    } else if (ch === '"') inString = true
    else if (ch === open) depth++
    else if (ch === close && --depth === 0) {
      try {
        return JSON.parse(raw.slice(start, i + 1))
      } catch {
        throw new ExtractionError("Model output was not valid JSON")
      }
    }
  }
  throw new ExtractionError("Model output was truncated")
}

export const UNREADABLE_MESSAGE =
  "Could not parse blood test data from the report. Please ensure the report is clear and contains blood test results."
export const NO_TESTS_MESSAGE =
  "No blood test results found in the uploaded file. Please upload a clear image of a blood test report."

export function parseExtraction(raw: string): { tests: BloodTest[]; skipped: number } {
  let data: unknown
  try {
    data = extractJson(raw)
  } catch {
    throw new ExtractionError(UNREADABLE_MESSAGE)
  }

  const rows = Array.isArray(data) ? data : (data as { tests?: unknown } | null)?.tests
  if (!Array.isArray(rows)) throw new ExtractionError(UNREADABLE_MESSAGE)

  const tests = rows.map(normaliseTest).filter((t): t is BloodTest => t !== null)
  if (tests.length === 0) throw new ExtractionError(NO_TESTS_MESSAGE)
  return { tests, skipped: rows.length - tests.length }
}

export function summarise(tests: BloodTest[]) {
  const normal = tests.filter((t) => t.status === "Normal").length
  return { total: tests.length, normal, abnormal: tests.length - normal }
}
