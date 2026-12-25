import assert from "node:assert/strict"
import test from "node:test"
import { buildResult } from "../lib/extraction.ts"
import { buildPrintHtml, generateCSV, generatePDF, openPrintView } from "../lib/export-utils.ts"
import { loincFor, toFhirBundle } from "../lib/fhir.ts"
import { clearResult, loadResult, saveResult } from "../lib/saved-results.ts"

const row = (test_name, value, unit, normal_range, status = "High") => ({ test_name, value, unit, normal_range, status })
const data = (...rows) => buildResult(rows)

test("print view escapes text taken from the uploaded report", () => {
  const html = buildPrintHtml(data(row("<img src=x onerror=alert(1)>", "5", '"><script>', "0-1")))
  assert.ok(!html.includes("<img"))
  assert.ok(!html.includes('"><script>'))
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"))
})

test("CSV neutralises spreadsheet formulas but keeps signed numbers", () => {
  const csv = generateCSV(data(row('=HYPERLINK("http://x")', "-5", "mmol/L", "-2-2"), row("Base, Excess", "1", "", "0-2")))
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")","-5"`))
  assert.ok(csv.includes('"Base, Excess"'))
})

test("PDF export paginates a long report", async () => {
  const rows = Array.from({ length: 80 }, (_, i) => row(`A very long investigation name that will not fit ${i}`, "5", "µIU/mL", "≤ 4"))
  const doc = await generatePDF(data(...rows))
  assert.ok(doc.getNumberOfPages() >= 3)
})

test("CSV, PDF and print carry critical flags, unread rows and unchecked statuses", async () => {
  const report = data(
    row("Glucose, Fasting", ">600", "mg/dL", "70-99"), row("Dengue NS1", "Positive", "", ""),
    row("<b>Ferritin</b>", "", "", ""), row("", "", "", ""),
  )
  const csv = generateCSV(report).split("\n")
  assert.equal(csv[1], '"Glucose, Fasting",">600","mg/dL","70-99","High","high","computed","Other"')
  assert.equal(csv[2], '"Dengue NS1","Positive","","","High","","reported","Other"')
  assert.equal(csv[3], '"<b>Ferritin</b>","","","","Not read","","",""')
  assert.match(csv[4], /^"\(name not readable\)".*"Not read"/)

  const html = buildPrintHtml(report)
  const pdf = (await generatePDF(report)).output()
  for (const text of [html, pdf]) {
    assert.match(text, /Contact a doctor now: Glucose, Fasting/)
    assert.match(text, /Critical high/)
    assert.match(text, /High\*/)
    assert.match(text, /could not be read reliably/)
    assert.match(text, /Status as printed by the lab/)
  }
  assert.ok(html.includes("&lt;b&gt;Ferritin&lt;/b&gt;") && !html.includes("<b>Ferritin"))

  const clean = buildPrintHtml(data(row("Sodium", "140", "mmol/L", "135-145")))
  assert.ok(!clean.includes('class="notice'))
})

test("a blocked print window is reported, not passed off as success", () => {
  globalThis.window = { open: () => null }
  try {
    assert.throws(() => openPrintView(data(row("Sodium", "140", "mmol/L", "135-145"))), /blocked the print page/)
  } finally {
    delete globalThis.window
  }
})

test("FHIR bundle links one observation per result with codes, flags and ranges", () => {
  let n = 0
  const { tests } = data(row("Potassium", "8.00", "mEq/L", "3.50 - 5.10"), row("TSH", "<0.01", "mU/L", "0.4 - 4.0"), row("Dengue NS1", "Positive", "", ""))
  const bundle = toFhirBundle(tests, () => `id-${++n}`)
  const [report, potassium, tsh, dengue] = bundle.entry.map((e) => e.resource)
  assert.deepEqual(report.result.map((r) => r.reference), bundle.entry.slice(1).map((e) => e.fullUrl))
  assert.equal(new Set(bundle.entry.map((e) => e.fullUrl)).size, 4)
  assert.equal(potassium.code.coding[0].code, "2823-3")
  assert.deepEqual(potassium.valueQuantity, { value: 8, unit: "mEq/L" })
  assert.equal(potassium.interpretation[0].coding[0].code, "HH")
  assert.deepEqual(potassium.referenceRange[0].high, { value: 5.1, unit: "mEq/L" })
  assert.equal(tsh.valueQuantity.comparator, "<")
  assert.equal(dengue.valueString, "Positive")
  assert.equal(dengue.code.coding, undefined)
})

test("a LOINC code is withheld when the unit does not match its definition", () => {
  assert.equal(loincFor("Glucose", "mg/dL"), "2345-7")
  assert.equal(loincFor("Glucose", "mmol/L"), null)
  assert.equal(loincFor("Estimated Average Glucose (eAG)", "mg/dL"), null)
  assert.equal(loincFor("Unheard-of Factor", "mg/dL"), null)
})

function memoryStore() {
  const map = new Map()
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k), map }
}

test("saved results expire 24 hours after the analysis, however often the page is reopened", () => {
  const store = memoryStore()
  const hour = 3_600_000
  const result = buildResult([row("Sodium", "140", "mmol/L", "135-145")])
  saveResult(store, result, 0)
  assert.deepEqual(loadResult(store, 23 * hour), result)
  assert.equal(loadResult(store, 24 * hour), null)
  assert.equal(store.map.size, 0)
})

test("saved results are re-validated, and malformed ones are cleared", () => {
  const store = memoryStore()
  for (const bad of ["{", "null", '{"_savedAt":0,"tests":[{}]}', '{"tests":[]}']) {
    store.map.set("bloodparser_results", bad)
    assert.equal(loadResult(store, 1), null, bad)
    assert.equal(store.map.size, 0, bad)
  }
  saveResult(store, buildResult([row("Sodium", "140", "mmol/L", "135-145")]), 0)
  clearResult(store)
  assert.equal(store.map.size, 0)
})
