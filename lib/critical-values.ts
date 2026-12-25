/**
 * Critical ("panic") call limits: results a lab would phone through rather than post.
 * Limits: Labcorp, "Critical Values", January 2024 (adult rows).
 * https://www.labcorp.com/content/dam/labcorp/drupal/811850_DX_TL_Critical(Panic)Values011924_FINAL.pdf
 * Labs set their own limits, so this is a prompt to seek care, never an all-clear.
 */

import { identifyAnalyte } from "./analytes.ts"
import { parseCensored, parseValue } from "./extraction.ts"

/** Multiplier into the limit's unit, or null when the printed unit is not understood. */
type ToUnit = (unit: string) => number | null

const gramsPerDl: ToUnit = (u) => (/^gm?\/dl$/.test(u) ? 1 : /^gm?\/l$/.test(u) ? 0.1 : null)
const mgPerDl = (molarFactor: number): ToUnit => (u) => (u === "mg/dl" ? 1 : u === "mmol/l" ? molarFactor : null)
const molar: ToUnit = (u) => (u === "mmol/l" || u === "meq/l" ? 1 : null)
const percent: ToUnit = (u) => (u === "%" ? 1 : null)

const thousandsPerUl: ToUnit = (u) => {
  if (/^(?:cells|\/)?\/?(?:cumm|cu\.?mm|mm3|ul|mcl)$/.test(u)) return 0.001
  if (/^(?:lakhs?|lacs?)\/(?:cumm|mm3|ul|mcl)$/.test(u)) return 100
  if (/^(?:k|thou|thousand|x?10[\^e*]?3)\/(?:cumm|mm3|ul|mcl)$/.test(u)) return 1
  if (/^x?10[\^e*]?9\/l$/.test(u)) return 1
  return null
}

const LIMITS: Record<string, { low: number; high: number; to: ToUnit }> = {
  potassium: { low: 2.5, high: 6.5, to: molar },
  sodium: { low: 120, high: 160, to: molar },
  calcium: { low: 7, high: 13, to: mgPerDl(4.008) },
  glucose: { low: 40, high: 500, to: mgPerDl(18.016) },
  hemoglobin: { low: 6.1, high: 21.4, to: gramsPerDl },
  hematocrit: { low: 18.1, high: 64.4, to: percent },
  platelets: { low: 21, high: 999, to: thousandsPerUl },
  wbc: { low: 1.1, high: 49.9, to: thousandsPerUl },
}

const normaliseUnit = (unit: string) =>
  unit.toLowerCase().replace(/[µμ]/g, "u").replace(/³/g, "3").replace(/⁹/g, "9").replace(/[×]/g, "x").replace(/\s+/g, "")

/** For a result past the analyser's limit (">600"), critical only when every possible value is. */
export function criticalLevel(name: string, value: string, unit: string): "low" | "high" | null {
  const limit = LIMITS[identifyAnalyte(name)?.id ?? ""]
  const factor = limit?.to(normaliseUnit(unit))
  if (!factor) return null

  const exact = parseValue(value)
  if (exact !== null) {
    const v = exact * factor
    return v < limit.low ? "low" : v > limit.high ? "high" : null
  }
  const censored = parseCensored(value)
  if (!censored) return null
  const v = censored.limit * factor
  switch (censored.comparator) {
    case "<":
      return v <= limit.low ? "low" : null
    case "<=":
      return v < limit.low ? "low" : null
    case ">":
      return v >= limit.high ? "high" : null
    case ">=":
      return v > limit.high ? "high" : null
  }
}
