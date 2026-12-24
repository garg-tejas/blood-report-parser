/**
 * Rule-based reader for OCR text laid out as "name  value  [flag]  range  [unit]".
 * Runs in the browser for on-device mode and in the evaluation as the model-free baseline.
 */

import { identifyAnalyte } from "./analytes.ts"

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
  String.raw`^(?<name>[A-Za-z].*?)\s+(?<value>[<>]?\s?${N})` +
    String.raw`(?:\s+(?<flag>[A-Za-z]+))?` +
    String.raw`\s+(?<range>${N}\s*[-–—]\s*${N}|(?:<=|>=|[<>≤≥])\s*${N})` +
    String.raw`(?:\s+(?<unit>[^\s].*))?$`,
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

export function parseReportText(text: string): RawRow[] {
  const rows: RawRow[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(ROW)?.groups
    if (!m) continue

    const name = m.name.trim().replace(/\s*[:|]$/, "")
    const unit = (m.unit ?? "").trim()
    // Prose continues after a number; a unit is one short token, sometimes with a squared metre.
    // A wide gap inside the name means the match ran across another column.
    if (GRADE.test(name) || /\s{3}/.test(name) || name.length > 60 || unit.split(/\s+/).length > 2 || unit.length > 20) continue

    rows.push({
      test_name: name,
      value: m.value.replace(/\s/g, ""),
      unit,
      normal_range: m.range.trim(),
      status: FLAGS[(m.flag ?? "").toLowerCase()] ?? "",
      category: identifyAnalyte(name)?.category ?? "Other",
    })
  }
  return rows
}
