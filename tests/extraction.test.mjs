import assert from "node:assert/strict"
import test from "node:test"
import {
  ExtractionError,
  computeStatus,
  extractJson,
  normaliseTest,
  parseExtraction,
  parseRange,
  summarise,
} from "../lib/extraction.ts"

const row = (overrides = {}) => ({
  test_name: "Hemoglobin",
  value: "12.5",
  unit: "g/dL",
  normal_range: "12.0-15.0",
  status: "Normal",
  category: "Complete Blood Count",
  ...overrides,
})

test("parseRange handles bounded, one-sided and unicode-dash ranges", () => {
  assert.deepEqual(parseRange("12.0-15.0"), { min: 12, max: 15, minInclusive: true, maxInclusive: true })
  assert.equal(parseRange("4,000 – 11,000 /µL").max, 11000)
  assert.equal(parseRange("0.4 to 4.0").min, 0.4)
  assert.deepEqual(parseRange("<5"), { min: null, max: 5, minInclusive: true, maxInclusive: false })
  assert.equal(parseRange("<=5").maxInclusive, true)
  assert.equal(parseRange(">=3").minInclusive, true)
  assert.equal(parseRange(">3").minInclusive, false)
})

test("parseRange rejects unusable text", () => {
  for (const text of ["", "see note", "15-12", "Negative"]) assert.equal(parseRange(text), null, text)
})

test("computeStatus compares against the range, honouring exclusive bounds", () => {
  assert.equal(computeStatus("12.5", "12.0-15.0"), "Normal")
  assert.equal(computeStatus("11.9", "12.0-15.0"), "Low")
  assert.equal(computeStatus("15.1", "12.0-15.0"), "High")
  assert.equal(computeStatus("12", "12-15"), "Normal")
  assert.equal(computeStatus("5", "<5"), "High")
  assert.equal(computeStatus("5", "<=5"), "Normal")
  assert.equal(computeStatus("3", ">3"), "Low")
  assert.equal(computeStatus("7,500", "4,000-11,000"), "Normal")
})

test("computeStatus declines when it cannot decide", () => {
  assert.equal(computeStatus("Negative", "Negative"), null)
  assert.equal(computeStatus("<0.5", "0-1"), null)
  assert.equal(computeStatus("12", "unknown"), null)
})

test("a computed status overrides a wrong model label", () => {
  assert.equal(normaliseTest(row({ value: "9.0", status: "Normal" })).status, "Low")
  assert.equal(normaliseTest(row({ value: "20", status: "normal" })).status, "High")
})

test("the model label is used when the status cannot be computed, case-insensitively", () => {
  const result = normaliseTest(row({ value: "Positive", normal_range: "Negative", status: "HIGH" }))
  assert.equal(result.status, "High")
})

test("rows with no name, no value or no trustworthy status are rejected", () => {
  assert.equal(normaliseTest(row({ test_name: " " })), null)
  assert.equal(normaliseTest(row({ value: null })), null)
  assert.equal(normaliseTest(row({ value: "Positive", normal_range: "", status: "Abnormal" })), null)
  for (const junk of [null, "x", 4, []]) assert.equal(normaliseTest(junk), null)
})

test("fields are trimmed, bounded and defaulted", () => {
  const result = normaliseTest(row({ test_name: ` ${"x".repeat(300)} `, value: 12.5, unit: undefined, category: "Cardio" }))
  assert.equal(result.test_name.length, 120)
  assert.equal(result.value, "12.5")
  assert.equal(result.unit, "")
  assert.equal(result.category, "Other")
})

test("extractJson survives fences, prose and braces inside strings", () => {
  const raw = 'Sure!\n```json\n{"tests":[{"test_name":"a } b","value":"1"}]}\n```\nHope that helps {really}'
  assert.equal(extractJson(raw).tests[0].test_name, "a } b")
})

test("extractJson reports missing, truncated and invalid JSON", () => {
  assert.throws(() => extractJson("no json here"), ExtractionError)
  assert.throws(() => extractJson('{"tests": [{"a": 1}'), /truncated/)
  assert.throws(() => extractJson("{not: json}"), /not valid JSON/)
})

test("parseExtraction accepts an object or a bare array and counts skipped rows", () => {
  const raw = JSON.stringify({ tests: [row(), row({ test_name: "" }), "junk"] })
  const { tests, skipped } = parseExtraction(raw)
  assert.equal(tests.length, 1)
  assert.equal(skipped, 2)
  assert.equal(parseExtraction(JSON.stringify([row()])).tests.length, 1)
})

test("parseExtraction raises user-facing errors", () => {
  assert.throws(() => parseExtraction("sorry"), /Could not parse blood test data/)
  assert.throws(() => parseExtraction('{"tests": "none"}'), /Could not parse blood test data/)
  assert.throws(() => parseExtraction('{"tests": []}'), /No blood test results/)
  assert.throws(() => parseExtraction(JSON.stringify({ tests: [row({ test_name: "" })] })), /No blood test results/)
})

test("summarise counts normal and abnormal", () => {
  const tests = [row(), row({ value: "9" }), row({ value: "20" })].map(normaliseTest)
  assert.deepEqual(summarise(tests), { total: 3, normal: 1, abnormal: 2 })
})
