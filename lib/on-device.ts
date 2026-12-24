/** On-device mode: OCR in a browser worker, so the image is never uploaded. */

import { buildResult, type AnalysisResult } from "./extraction.ts"
import { parseReportText } from "./table-parser.ts"

const ASSETS = "/ocr"

export async function analyzeOnDevice(image: File): Promise<AnalysisResult> {
  const { createWorker, PSM } = await import("tesseract.js")
  // All assets are served by this app (see scripts/copy-ocr-assets.mjs); nothing is fetched from a CDN.
  const worker = await createWorker("eng", 1, {
    workerPath: `${ASSETS}/worker.min.js`,
    corePath: ASSETS,
    langPath: ASSETS,
    workerBlobURL: false,
  })
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" })
    const { data } = await worker.recognize(image)
    return buildResult(parseReportText(data.text))
  } finally {
    await worker.terminate()
  }
}
