import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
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

test("on-device rows whose name starts with a digit are read", () => {
  const [vitaminD] = parseReportText("25 OH Vitamin D 12.0 30 - 100 ng/mL")
  assert.equal(vitaminD.test_name, "25 OH Vitamin D")
  assert.equal(vitaminD.value, "12.0")
})

test("on-device rows keep a sex-specific range whole instead of taking the first half", () => {
  for (const range of ["12-15 (F) 13-17 (M)", "12-15(F)/13-17(M)", "12-15 F, 13-17 M", "12-15F 13-17M"]) {
    const [hb] = parseReportText(`Hemoglobin      12.5      ${range} g/dL`)
    assert.equal(hb.unit, "g/dL", range)
    assert.equal(computeStatus(hb.value, hb.normal_range), null, range)
  }
})

test("an on-device line that looks like a result but cannot be read is skipped by name", () => {
  const { tests, skipped_names } = buildResult(parseReportText([
    "Sodium            140       136 - 145      mEq/L",
    "Creatinine        1.1       see note",
    "Factor Q          1.2.3x    200 - 900      pg/mL",
    "Registered on: 02:31 PM 02 Dec, 2X",
    "Age : 21 Years    125 Shivam Bungalow",
  ].join("\n")))
  assert.deepEqual(tests.map((t) => t.test_name), ["Sodium"])
  assert.deepEqual(skipped_names, ["Creatinine", "Factor Q"])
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

test("the evaluation refuses to score a mistyped mode or a missing key", () => {
  const { GEMINI_API_KEY, ZAI_API_KEY, ...env } = process.env
  for (const mode of ["foo", "vision", "ocr"]) {
    const run = spawnSync(process.execPath, ["--import", "./tests/register.mjs", "eval/run.mjs", "--mode", mode], {
      cwd: new URL("..", import.meta.url), env, encoding: "utf8",
    })
    assert.equal(run.status, 1, mode)
    assert.match(run.stderr, /Unknown mode "foo"|Set GEMINI_API_KEY/, mode)
  }
})
