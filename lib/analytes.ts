/** Recognises common analytes from the many ways labs print their names. */

import type { Range } from "./extraction.ts"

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

export type Category = (typeof CATEGORIES)[number]

export interface Analyte {
  id: string
  category: Category
  /** LOINC code and the unit family it is defined for; the code is only valid with a matching unit. */
  loinc?: { code: string; unit: RegExp }
}

const MASS = /^[mµuμ]?g\/dl$|^gm\/dl$/i
const MOLAR = /^m(?:mol|eq)\/l$/i
const ENZYME = /^i?u\/l$/i
const COUNT = /cumm|mm3|mm³|[µuμ]l|mcl|\/l$/i
const PERCENT = /^%$/

// Order matters: specific names come before the generic ones they contain.
const RULES: [RegExp, Analyte][] = [
  // Derived from HbA1c, so it is neither a measured glucose nor subject to glucose's critical limits.
  [/\beag\b|\b(?:average|mean)\s+(?:(?:blood|plasma)\s+)?(?:glucose|sugar)/i, { id: "average_glucose", category: "Metabolic Panel" }],
  [/a1c|glyc(?:at|osylat)ed/i, { id: "hba1c", category: "Metabolic Panel", loinc: { code: "4548-4", unit: PERCENT } }],
  [/\bmchc\b|corpuscular h(?:a)?emoglobin con|cell h(?:a)?emoglobin con/i, { id: "mchc", category: "Complete Blood Count", loinc: { code: "786-4", unit: MASS } }],
  [/\bmch\b|corpuscular h(?:a)?emoglobin|cell h(?:a)?emoglobin/i, { id: "mch", category: "Complete Blood Count", loinc: { code: "785-6", unit: /^pg$/i } }],
  [/\bmcv\b|corpuscular volume/i, { id: "mcv", category: "Complete Blood Count", loinc: { code: "787-2", unit: /^fl$/i } }],
  [/\bmpv\b|platelet volume|\bpdw\b|platelet distribution/i, { id: "platelet_index", category: "Complete Blood Count" }],
  [/\brdw\b|cell distribution/i, { id: "rdw", category: "Complete Blood Count", loinc: { code: "788-0", unit: PERCENT } }],
  [/h(?:a)?emoglobin|^hb$|^hgb$/i, { id: "hemoglobin", category: "Complete Blood Count", loinc: { code: "718-7", unit: MASS } }],
  [/h(?:a)?ematocrit|packed cell|\bpcv\b|\bhct\b/i, { id: "hematocrit", category: "Complete Blood Count", loinc: { code: "4544-3", unit: PERCENT } }],
  [/platelet/i, { id: "platelets", category: "Complete Blood Count", loinc: { code: "777-3", unit: COUNT } }],
  [/\b(?:wbc|tlc)\b|white blood|total leu[ck]ocyte/i, { id: "wbc", category: "Complete Blood Count", loinc: { code: "6690-2", unit: COUNT } }],
  [/\brbc\b|red blood cell|erythrocyte count/i, { id: "rbc", category: "Complete Blood Count", loinc: { code: "789-8", unit: COUNT } }],
  [/neutrophil|lymphocyte|eosinophil|monocyte|basophil|\besr\b|sedimentation/i, { id: "wbc_differential", category: "Complete Blood Count" }],
  [/non.?hdl|vldl|ratio.*(?:chol|hdl|ldl)|(?:chol|hdl|ldl).*ratio|(?:hdl|ldl)\s*\/|\/\s*(?:hdl|ldl)/i, { id: "lipid_derived", category: "Lipid Profile" }],
  [/\bhdl\b/i, { id: "hdl", category: "Lipid Profile", loinc: { code: "2085-9", unit: MASS } }],
  [/\bldl\b/i, { id: "ldl", category: "Lipid Profile" }],
  [/triglyceride/i, { id: "triglycerides", category: "Lipid Profile", loinc: { code: "2571-8", unit: MASS } }],
  [/cholesterol/i, { id: "cholesterol", category: "Lipid Profile", loinc: { code: "2093-3", unit: MASS } }],
  [/\b(?:ast|sgot)\b.*\b(?:alt|sgpt)\b|\ba\s*[:/]\s*g\b|\balbumin.*globulin/i, { id: "liver_ratio", category: "Liver Function" }],
  [/\bast\b|\bsgot\b|aspartate/i, { id: "ast", category: "Liver Function", loinc: { code: "1920-8", unit: ENZYME } }],
  [/\balt\b|\bsgpt\b|alanine/i, { id: "alt", category: "Liver Function", loinc: { code: "1742-6", unit: ENZYME } }],
  [/alkaline phosphatase|\balp\b/i, { id: "alp", category: "Liver Function", loinc: { code: "6768-6", unit: ENZYME } }],
  [/ggtp?|gamma.?glutamyl/i, { id: "ggt", category: "Liver Function" }],
  [/bilirubin.*\bindirect|\bindirect.*bilirubin/i, { id: "bilirubin_indirect", category: "Liver Function" }],
  [/bilirubin.*\bdirect|\bdirect.*bilirubin/i, { id: "bilirubin_direct", category: "Liver Function", loinc: { code: "1968-7", unit: MASS } }],
  [/bilirubin/i, { id: "bilirubin_total", category: "Liver Function", loinc: { code: "1975-2", unit: MASS } }],
  [/(?:albumin|protein).*creatinine|creatinine.*(?:clearance|ratio)|bun.*ratio/i, { id: "kidney_ratio", category: "Kidney Function" }],
  [/creatinine/i, { id: "creatinine", category: "Kidney Function", loinc: { code: "2160-0", unit: MASS } }],
  [/\be?gfr\b|glomerular/i, { id: "egfr", category: "Kidney Function" }],
  [/\bbun\b|urea nitrogen/i, { id: "bun", category: "Kidney Function", loinc: { code: "3094-0", unit: MASS } }],
  [/\burea\b/i, { id: "urea", category: "Kidney Function" }],
  [/uric acid|\burate\b/i, { id: "uric_acid", category: "Kidney Function", loinc: { code: "3084-1", unit: MASS } }],
  [/(?<!(?:pre|micro)[\s-]?)\balbumin/i, { id: "albumin", category: "Liver Function", loinc: { code: "1751-7", unit: MASS } }],
  [/total protein|protein,? total/i, { id: "total_protein", category: "Liver Function", loinc: { code: "2885-2", unit: MASS } }],
  [/glucose|blood sugar/i, { id: "glucose", category: "Metabolic Panel", loinc: { code: "2345-7", unit: MASS } }],
  [/sodium/i, { id: "sodium", category: "Metabolic Panel", loinc: { code: "2951-2", unit: MOLAR } }],
  [/potassium/i, { id: "potassium", category: "Metabolic Panel", loinc: { code: "2823-3", unit: MOLAR } }],
  [/chloride/i, { id: "chloride", category: "Metabolic Panel", loinc: { code: "2075-0", unit: MOLAR } }],
  [/bicarbonate/i, { id: "bicarbonate", category: "Metabolic Panel", loinc: { code: "1963-8", unit: MOLAR } }],
  [/ioni[sz]ed calcium|calcium.*ioni[sz]ed/i, { id: "ionized_calcium", category: "Metabolic Panel" }],
  [/calcium/i, { id: "calcium", category: "Metabolic Panel", loinc: { code: "17861-6", unit: MASS } }],
  [/magnesium/i, { id: "magnesium", category: "Vitamins & Minerals", loinc: { code: "19123-9", unit: MASS } }],
  [/phosph(?:orus|ate)/i, { id: "phosphorus", category: "Vitamins & Minerals", loinc: { code: "2777-1", unit: MASS } }],
  [/anti.?tpo|anti.?-?\s?tg|thyroglobulin|thyroid peroxidase/i, { id: "thyroid_antibody", category: "Thyroid Function" }],
  [/\btsh\b|thyrotropin|thyroid stimulating/i, { id: "tsh", category: "Thyroid Function", loinc: { code: "3016-3", unit: /^[mµuμ]i?u\/m?l$/i } }],
  [/\bf?t[34]\b|thyroxine|triiodothyronine/i, { id: "thyroid_hormone", category: "Thyroid Function" }],
  [/vitamin|ferritin|\biron\b|folate|folic/i, { id: "vitamin_mineral", category: "Vitamins & Minerals" }],
]

const NOT_BLOOD = /\burin(?:e|ary)\b|\bcsf\b|\bstool\b|\bfluid\b/i

export function identifyAnalyte(name: string): Analyte | null {
  if (NOT_BLOOD.test(name)) return null
  return RULES.find(([pattern]) => pattern.test(name))?.[1] ?? null
}

/**
 * Typical adult upper reference limits, used only for order of magnitude. OCR and vision models drop
 * decimal points ("4.5 - 5.5" read as "45-55"), which would turn a normal result into a false "Low".
 */
const TYPICAL_UPPER: Record<string, { upper: number; unit: RegExp }> = {
  rbc: { upper: 5.5, unit: /^(?:mill|million|m|x?10[\^e*]?6)\/(?:cumm|mm3|[uµμ]l|mcl)$/i },
  hemoglobin: { upper: 17, unit: /^gm?\/dl$/i },
  mchc: { upper: 36, unit: /^gm?\/dl$/i },
  total_protein: { upper: 8.3, unit: /^gm?\/dl$/i },
  albumin: { upper: 5, unit: /^gm?\/dl$/i },
  creatinine: { upper: 1.3, unit: /^mg\/dl$/i },
  uric_acid: { upper: 7.2, unit: /^mg\/dl$/i },
  calcium: { upper: 10.5, unit: /^mg\/dl$/i },
  magnesium: { upper: 2.4, unit: /^mg\/dl$/i },
  phosphorus: { upper: 4.8, unit: /^mg\/dl$/i },
  potassium: { upper: 5.1, unit: MOLAR },
  sodium: { upper: 145, unit: MOLAR },
  chloride: { upper: 107, unit: MOLAR },
}

/** False when a printed range is several times off for this analyte and unit, as a lost decimal point makes it. */
export function isPlausibleRange(name: string, unit: string, range: Range): boolean {
  const typical = TYPICAL_UPPER[identifyAnalyte(name)?.id ?? ""]
  if (!typical || range.max === null || !typical.unit.test(unit.replace(/\s+/g, ""))) return true
  const ratio = range.max / typical.upper
  return ratio > 0.25 && ratio < 4
}
