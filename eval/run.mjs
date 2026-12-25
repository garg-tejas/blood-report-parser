/**
 * Measures extraction against eval/ground-truth.json (13 bundled sample reports).
 *
 *   pnpm eval                    on-device path, from the cached OCR text; no keys, no network
 *   pnpm eval --refresh          the same, running OCR again first
 *   pnpm eval --mode vision      Gemini vision path; needs GEMINI_API_KEY
 *   pnpm eval --mode ocr         GLM-OCR + Gemini path; needs GEMINI_API_KEY and ZAI_API_KEY
 *
 * Writes eval/results/<mode>.json, unless a provider fails: an outage is not a score.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { parseArgs } from "node:util"
import { ExtractionError, buildResult, parseExtraction } from "../lib/extraction.ts"
import { parseReportText } from "../lib/table-parser.ts"
import { score } from "./score.mjs"

const here = import.meta.dirname
const samples = path.join(here, "..", "sample reports")
const textDir = path.join(here, "ocr-text")
const { values: args } = parseArgs({
  options: { mode: { type: "string", default: "on-device" }, refresh: { type: "boolean", default: false } },
})

if (!["on-device", "vision", "ocr"].includes(args.mode)) throw new Error(`Unknown mode "${args.mode}"`)

const truth = JSON.parse(readFileSync(path.join(here, "ground-truth.json"), "utf8"))
const files = Object.keys(truth)
const textPath = (file) => path.join(textDir, file.replace(/\.png$/, ".txt"))

async function refreshText() {
  const { createWorker, PSM } = await import("tesseract.js")
  const data = path.dirname(createRequire(import.meta.url).resolve("@tesseract.js-data/eng/package.json"))
  const worker = await createWorker("eng", 1, { langPath: path.join(data, "4.0.0_best_int"), cacheMethod: "none" })
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" })
  mkdirSync(textDir, { recursive: true })
  for (const file of files) {
    writeFileSync(textPath(file), (await worker.recognize(path.join(samples, file))).data.text)
  }
  await worker.terminate()
}

async function extractor(mode) {
  if (mode === "on-device") {
    if (args.refresh) await refreshText()
    return (file) => buildResult(parseReportText(readFileSync(textPath(file), "utf8")))
  }
  const { extractFromFile, extractFromText } = await import("../lib/gemini.ts")
  const { runGlmOcr } = await import("../lib/glm-ocr.ts")
  const missing = ["GEMINI_API_KEY", ...(mode === "ocr" ? ["ZAI_API_KEY"] : [])].filter((key) => !process.env[key])
  if (missing.length > 0) throw new Error(`Set ${missing.join(" and ")} to evaluate the ${mode} path.`)
  return async (file) => {
    const base64 = readFileSync(path.join(samples, file)).toString("base64")
    const deadline = Date.now() + 120_000
    if (mode === "vision") return parseExtraction(await extractFromFile(base64, "image/png", deadline))
    return parseExtraction(await extractFromText(await runGlmOcr({ base64, mimeType: "image/png", deadline }), deadline))
  }
}

const extract = await extractor(args.mode)
const reports = {}
for (const file of files) {
  let actual = []
  try {
    actual = (await extract(file)).tests
  } catch (error) {
    // A report that yields nothing counts as all rows missed; a provider failure stops the run.
    if (!(error instanceof ExtractionError)) throw error
    console.error(`${file}: ${error.message}`)
  }
  reports[file] = { expected: truth[file], actual }
}

const result = score(reports)
const { errors, ...metrics } = result
console.table(metrics)
if (errors.length > 0) console.table(errors)

mkdirSync(path.join(here, "results"), { recursive: true })
writeFileSync(path.join(here, "results", `${args.mode}.json`), `${JSON.stringify(result, null, 2)}\n`)
