/** Validation of model-extracted blood test rows; pure, no model or network dependency. */

import { criticalLevel } from "./critical-values.ts"
import { CATEGORIES, isPlausibleRange } from "./analytes.ts"

export type TestStatus = "Normal" | "High" | "Low"

export interface BloodTest {
  test_name: string
  value: string
  unit: string
  normal_range: string
  status: TestStatus
  category: string
  /** "computed" from the value and its range or critical limit, or "reported" when only the source's own label was available. */
  status_source: "computed" | "reported"
  /** Set when the value is past a published critical-call limit. */
  critical: "low" | "high" | null
}

export interface AnalysisResult {
  tests: BloodTest[]
  summary: { total: number; normal: number; abnormal: number }
  skipped: number
  /** Names of the skipped rows that had one, so a dropped result is never silent. */
  skipped_names: string[]
  /** The built-in demo report, not the user's own results. */
  sample?: boolean
}

export class ExtractionError extends Error {}

export interface Range {
  min: number | null
  max: number | null
  minInclusive: boolean
  maxInclusive: boolean
}

const NUM = String.raw`([-+]?\d+(?:\.\d+)?)`
// Western (1,234,567) and Indian (12,34,567) digit grouping; "4,5" is left alone as it may be a decimal comma.
const GROUPED = /(?<![\d.,])[1-9]\d{0,2}(?:,\d{2,3})*,\d{3}(?![\d,])/g
const BETWEEN = String.raw`${NUM}\s*(?:-|to)\s*${NUM}`
const UPPER = String.raw`(<=|≤|<|up\s?to|less than)\s*${NUM}`
const LOWER = String.raw`(>=|≥|>|more than|greater than)\s*${NUM}`
// Ranges that differ by sex or age need patient context that is deliberately not extracted.
const DEMOGRAPHIC =
  /\b(?:males?|females?|men|women|boys?|girls?|adults?|child(?:ren)?|infants?|newborns?|neonat\w*|pregnan\w*|trimester|\w*menopaus\w*|years?|yrs?|months?)\b|[♂♀]/i
// A lone "M" or "F" is a sex too ("12-15 F", "13-17M"), unless it is part of a unit: "M/µL" (millions), "1.73 m²", "/m".
const SEX_LETTER = /(?<![a-zµμ/]|1\.73\s?)[mf](?![a-z²³^]|[23](?![\d.])|\s*\/(?!\s*[mf](?![a-z])))|(?<=[mf]\s*\/\s*)[mf](?![a-z])/i
const ANOTHER_RANGE = new RegExp(`${BETWEEN}|${UPPER}|${LOWER}`, "i")
const HEALTHY_TIER = /^\W*(?:normal|desirable|optimal|negative|non[\s-]?reactive|sufficien\w*)\b/i
const UNHEALTHY_TIER = /^\W*(?:deficien\w*|insufficien\w*|borderline|high|low|elevated|abnormal|positive|reactive|(?:pre)?diabet\w*|critical)\b/i

function cleanNumberText(text: string): string {
  return text
    .replace(/[–—−]/g, "-")
    .replace(GROUPED, (n) => n.replace(/,/g, ""))
    .trim()
}

/**
 * Whether the text after a range leaves it as the one healthy range. A cut-off number ("0.5 - 4,5"), a second range
 * ("12-15, 13-17") or an unhealthy tier ("<20 deficient") does not; "<200 desirable, 200-239 borderline" does.
 */
function isWholeRange(rest: string): boolean {
  if (/^(?:[.,:/]?\d|\s*(?:-|to)\s*\d)/i.test(rest) || UNHEALTHY_TIER.test(rest)) return false
  return HEALTHY_TIER.test(rest) || !ANOTHER_RANGE.test(rest)
}

/** Parses "12-15", "12 to 15", "<5", "<=5", ">3", "≥3"; null when the text is not one usable range. */
export function parseRange(text: string): Range | null {
  const t = cleanNumberText(text)
  if (DEMOGRAPHIC.test(t) || SEX_LETTER.test(t)) return null

  const match = (pattern: string) => {
    const m = t.match(new RegExp(`^${pattern}`, "i"))
    return m && isWholeRange(t.slice(m[0].length)) ? m : null
  }

  const between = match(BETWEEN)
  if (between) {
    const min = Number(between[1])
    const max = Number(between[2])
    return min <= max ? { min, max, minInclusive: true, maxInclusive: true } : null
  }

  const upper = match(UPPER)
  if (upper) {
    const inclusive = /^(<=|≤|up)/i.test(upper[1])
    return { min: null, max: Number(upper[2]), minInclusive: true, maxInclusive: inclusive }
  }

  const lower = match(LOWER)
  if (lower) {
    const inclusive = /^(>=|≥)/.test(lower[1])
    return { min: Number(lower[2]), max: null, minInclusive: inclusive, maxInclusive: true }
  }

  return null
}

/** A plain numeric result ("12.5", "7,500", "1,50,000"), or null. */
export function parseValue(value: string): number | null {
  const cleaned = cleanNumberText(value)
  return /^[-+]?\d+(?:\.\d+)?$/.test(cleaned) ? Number(cleaned) : null
}

/** A result past the analyser's limit ("<0.01", ">600", "≥ 1,000"): the true value lies beyond `limit`. */
export interface Censored {
  comparator: "<" | "<=" | ">" | ">="
  limit: number
}

export function parseCensored(value: string): Censored | null {
  const m = cleanNumberText(value).match(/^(<=|>=|[<>≤≥])\s*(\d+(?:\.\d+)?)$/)
  if (!m) return null
  const comparator = m[1].replace("≤", "<=").replace("≥", ">=") as Censored["comparator"]
  return { comparator, limit: Number(m[2]) }
}

/** High/Low/Normal from a value and its range; null when it cannot be decided. */
export function computeStatus(value: string, normalRange: string): TestStatus | null {
  const range = parseRange(normalRange)
  if (!range) return null

  const n = parseValue(value)
  if (n === null) {
    const censored = parseCensored(value)
    return censored && censoredStatus(censored, range)
  }

  if (range.min !== null && (range.minInclusive ? n < range.min : n <= range.min)) return "Low"
  if (range.max !== null && (range.maxInclusive ? n > range.max : n >= range.max)) return "High"
  return "Normal"
}

/** Decided only when every possible value agrees. */
function censoredStatus({ comparator, limit }: Censored, { min, max, minInclusive, maxInclusive }: Range): TestStatus | null {
  // "≤12" against 12-15 may be exactly 12, which is in range; "<12" may not.
  const orEqual = comparator.endsWith("=")
  if (comparator.startsWith("<")) {
    if (min !== null && (limit < min || (limit === min && !(orEqual && minInclusive)))) return "Low"
    if (min === null && max !== null && (limit < max || (limit === max && (!orEqual || maxInclusive)))) return "Normal"
  } else {
    if (max !== null && (limit > max || (limit === max && !(orEqual && maxInclusive)))) return "High"
    if (max === null && min !== null && (limit > min || (limit === min && (!orEqual || minInclusive)))) return "Normal"
  }
  return null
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

/** Splits a trailing flag or repeated unit off a numeric result: "12.5 H", "*57.5", "9.8 g/dL". */
function cleanValue(raw: string, unit: string): string {
  let v = raw.replace(/^\*+\s*|\s*\*+$/g, "")
  if (unit && v.toLowerCase().endsWith(unit.toLowerCase())) v = v.slice(0, -unit.length).trim()
  const flagged = v.match(/^((?:[<>]=?|[≤≥])?\s*[-+]?[\d.,]+)\s*(?:\(?(?:H|L|high|low)\)?)$/i)
  return flagged ? flagged[1] : v || raw
}

/**
 * One validated row, or null when it lacks a name, a value, a believable range, or any trustworthy status.
 * A status computed from the value and reference range takes precedence over the model's label. Without a usable
 * range, a value past a critical limit is High or Low whatever the label says.
 */
export function normaliseTest(raw: unknown): BloodTest | null {
  if (typeof raw !== "object" || raw === null) return null
  const row = raw as Record<string, unknown>

  const test_name = text(row.test_name, 120)
  const unit = text(row.unit, 30)
  const rawValue = text(row.value, 40)
  if (!test_name || !rawValue) return null
  const value = cleanValue(rawValue, unit)

  const normal_range = text(row.normal_range, 60)
  const range = parseRange(normal_range)
  // A misread range makes the status meaningless, so the row is reported as unreadable instead.
  if (range && !isPlausibleRange(test_name, unit, range)) return null

  const critical = criticalLevel(test_name, value, unit)
  const computed = computeStatus(value, normal_range) ?? (critical && (critical === "high" ? "High" : "Low"))
  const status = computed ?? modelStatus(row.status)
  if (!status) return null

  const category = text(row.category, 60)
  return {
    test_name,
    value,
    unit,
    normal_range,
    status,
    category: (CATEGORIES as readonly string[]).includes(category) ? category : "Other",
    status_source: computed ? "computed" : "reported",
    critical,
  }
}

/** End index of the balanced JSON value opening at `start`, or -1 when it never closes. */
function balancedEnd(raw: string, start: number): number {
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
    else if (ch === close && --depth === 0) return i
  }
  return -1
}

const holdsRows = (data: unknown): boolean =>
  Array.isArray(data)
    ? data.some((row) => typeof row === "object" && row !== null)
    : typeof data === "object" && data !== null && "tests" in data

/**
 * The JSON value that holds test rows, tolerating fences and surrounding prose. Bracketed prose
 * such as "[1]" before the payload is passed over; without a row payload the first value is returned.
 */
export function extractJson(raw: string): unknown {
  let fallback: { value: unknown } | null = null
  let failure = "No JSON found in model output"

  for (let from = 0; ; ) {
    const offset = raw.slice(from).search(/[{[]/)
    if (offset < 0) break
    const start = from + offset
    const end = balancedEnd(raw, start)
    if (end < 0) {
      failure = "Model output was truncated"
      break
    }
    try {
      const value: unknown = JSON.parse(raw.slice(start, end + 1))
      if (holdsRows(value)) return value
      fallback ??= { value }
    } catch {
      failure = "Model output was not valid JSON"
    }
    from = end + 1
  }

  if (fallback && failure !== "Model output was truncated") return fallback.value
  throw new ExtractionError(failure)
}

export const UNREADABLE_MESSAGE =
  "Could not parse blood test data from the report. Please ensure the report is clear and contains blood test results."
export const NO_TESTS_MESSAGE =
  "No blood test results found in the uploaded file. Please upload a clear image of a blood test report."

/** Validates raw rows from any source (vision model, OCR text model, on-device parser). */
export function buildResult(rows: unknown[]): AnalysisResult {
  const tests: BloodTest[] = []
  const skipped_names: string[] = []
  for (const row of rows) {
    const parsed = normaliseTest(row)
    if (parsed) tests.push(parsed)
    else {
      const name = text((row as Record<string, unknown> | null)?.test_name, 120)
      if (name) skipped_names.push(name)
    }
  }
  if (tests.length === 0) throw new ExtractionError(NO_TESTS_MESSAGE)
  return { tests, summary: summarise(tests), skipped: rows.length - tests.length, skipped_names }
}

export function parseExtraction(raw: string): AnalysisResult {
  let data: unknown
  try {
    data = extractJson(raw)
  } catch {
    throw new ExtractionError(UNREADABLE_MESSAGE)
  }

  const rows = Array.isArray(data) ? data : (data as { tests?: unknown } | null)?.tests
  if (!Array.isArray(rows)) throw new ExtractionError(UNREADABLE_MESSAGE)
  return buildResult(rows)
}

export function summarise(tests: BloodTest[]) {
  const normal = tests.filter((t) => t.status === "Normal").length
  return { total: tests.length, normal, abnormal: tests.length - normal }
}
