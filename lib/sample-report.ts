import groundTruth from "../eval/ground-truth.json" with { type: "json" }
import { identifyAnalyte } from "./analytes.ts"
import { buildResult, type AnalysisResult } from "./extraction.ts"

const PANELS = ["cbc-test.png", "electrolytes-test.png", "lipid-profile-test.png", "thyroid-profile-test.png"] as const

/** The hand-labelled rows of four bundled sample reports, through the same validation as an upload. */
export function sampleResult(): AnalysisResult {
  const result = buildResult(
    PANELS.flatMap((panel) =>
      groundTruth[panel].map((row) => ({ ...row, category: identifyAnalyte(row.test_name)?.category ?? "Other" })),
    ),
  )
  return { ...result, sample: true }
}
