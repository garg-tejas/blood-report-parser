import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { score } from "../eval/score.mjs"
import { buildResult, computeStatus } from "../lib/extraction.ts"
import { parseReportText } from "../lib/table-parser.ts"

const read = (path) => readFileSync(new URL(`../eval/${path}`, import.meta.url), "utf8")
const truth = JSON.parse(read("ground-truth.json"))

test("computed status agrees with every hand-labelled row that has a range", () => {
  const rows = Object.values(truth).flat()
  assert.equal(rows.length, 114)
  for (const r of rows) if (r.normal_range) assert.equal(computeStatus(r.value, r.normal_range), r.status, r.test_name)
})

test("computed status catches out-of-range results the samples print without a flag", () => {
  const unflagged = Object.values(truth).flat()
    .filter((r) => r.normal_range && !r.printed_flag && computeStatus(r.value, r.normal_range) !== "Normal")
    .map((r) => r.test_name)
  assert.deepEqual(unflagged, ["Albumin", "Glucose, Fasting", "Albumin", "A : G Ratio"])
})

test("the committed on-device result is reproducible and shows no wrong status", () => {
  const reports = Object.fromEntries(
    Object.entries(truth).map(([file, expected]) => {
      const rows = parseReportText(read(`ocr-text/${file.replace(".png", ".txt")}`))
      return [file, { expected, actual: rows.length > 0 ? buildResult(rows).tests : [] }]
    }),
  )
  const result = score(reports)
  assert.deepEqual(result, JSON.parse(read("results/on-device.json")))
  assert.equal(result.wrong_status_shown, 0)
})

test("interpretation tables and prose are not read as results", () => {
  const text = [
    "Borderline High      200 - 239     130 - 159",
    "High                 >240          <60       160-189",
    "INR 2.0 - 3.0 of systemic embolism in tissue heart valves",
    "Registered on: 02:31 PM 02 Dec, 2X",
    "Sodium      110.00     Low    136.00 - 145.00     mEq/L",
  ].join("\n")
  assert.deepEqual(parseReportText(text).map((r) => r.test_name), ["Sodium"])
})

test("the scorer counts misses, extras and wrong fields", () => {
  const e = { test_name: "AST (SGOT)", value: "16.00", normal_range: "15 - 40", unit: "U/L", status: "Normal" }
  const right = { ...e, test_name: "AST", value: "16", normal_range: "15.0-40.0" }
  assert.equal(score({ a: { expected: [e], actual: [right] } }).row_exact, 1)
  const wrong = score({ a: { expected: [e, { ...e, test_name: "Sodium" }], actual: [{ ...right, status: "Low" }, { ...e, test_name: "Zinc" }] } })
  assert.equal(wrong.recall, 0.5)
  assert.equal(wrong.precision, 0.5)
  assert.equal(wrong.wrong_status_shown, 1)
})
