/**
 * Rule-based reader for OCR text laid out as "name  value  [flag]  range  [unit]".
 * Runs in the browser for on-device mode and in the evaluation as the model-free baseline.
 */

import { identifyAnalyte } from "./analytes.ts"
import { parseRange } from "./extraction.ts"

export interface RawRow {
  test_name: string
  value: string
  unit: string
  normal_range: string
  status: string
  category: string
}

const N = String.raw`\d+(?:[.,]\d+)*`
const ROW = new RegExp(
  String.raw`^(?<name>(?:\d{1,2}(?:,\d{2})?[\s-]?)?[A-Za-z].*?)\s+(?<value>[<>]?\s?${N})` +
    String.raw`(?:\s+(?<flag>[A-Za-z]+))?` +
    String.raw`\s+(?<range>${N}\s*[-–—]\s*${N}|(?:<=|>=|[<>≤≥])\s*${N})` +
    String.raw`(?:(?:\s+|(?=[(,;/]|[FMfm]\b))(?<unit>[^\s].*))?$`,
)
const FLAGS: Record<string, string> = {
  h: "High",
  high: "High",
  l: "Low",
  low: "Low",
  positive: "High",
  posotive: "High",
}
// Interpretation tables ("Borderline High  200 - 239  ...") look like rows but carry no result.
const GRADE = /^(?:very |above |near |borderline ?)*(?:high|low|optimal|normal|desirable|deficien\w*|sufficien\w*|negative|positive|equivocal)$/i

const RESULT_CELL = /^(?:[<>≤≥]?\s?\d|(?:non[\s-]?|not )?(?:reactive|positive|negative|detected)\b)/i
const RANGE = new RegExp(String.raw`${N}\s*[-–—]\s*${N}|[<>≤≥]\s*${N}`)

function readRow(line: string): RawRow | null {
  const m = line.match(ROW)?.groups
  if (!m) return null

  const name = m.name.trim().replace(/\s*[:|]$/, "")
  let range = m.range.trim()
  let unit = (m.unit ?? "").trim()
  // "12-15 (F) 13-17 (M) g/dL": what follows the first range changes its meaning, so it belongs to the range.
  if (parseRange(range) && !parseRange(`${range} ${unit}`)) {
    range = `${range} ${unit}`
    unit = unit.split(/\s+/).at(-1) ?? ""
  }
  // Prose continues after a number; a unit is one short token, sometimes with a squared metre.
  // A wide gap inside the name means the match ran across another column.
  if (GRADE.test(name) || /\s{3}/.test(name) || name.length > 60 || unit.split(/\s+/).length > 2 || unit.length > 20) return null

  return {
    test_name: name,
    value: m.value.replace(/\s/g, ""),
    unit,
    normal_range: range,
    status: FLAGS[(m.flag ?? "").toLowerCase()] ?? "",
    category: identifyAnalyte(name)?.category ?? "Other",
  }
}

/** The name on a line laid out like a result that could not be read, or null for anything else. */
function unreadName(line: string): string | null {
  const [name, result = "", ...rest] = line.split(/\s{2,}|\t/)
  if (!/[A-Za-z]{2}/.test(name) || name.length > 60 || GRADE.test(name) || !RESULT_CELL.test(result)) return null
  return identifyAnalyte(name) || rest.some((cell) => RANGE.test(cell)) ? name : null
}

/** One row per result line. A line that looks like a result but cannot be read yields a row without a value, so validation skips it by name. */
export function parseReportText(text: string): RawRow[] {
  return text.split(/\r?\n/).flatMap((raw) => {
    const line = raw.trim()
    const row = readRow(line)
    if (row) return row
    const name = unreadName(line)
    return name ? { test_name: name, value: "", unit: "", normal_range: "", status: "", category: "Other" } : []
  })
}
