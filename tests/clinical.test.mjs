import assert from "node:assert/strict"
import test from "node:test"
import { CATEGORIES, identifyAnalyte } from "../lib/analytes.ts"
import { criticalLevel } from "../lib/critical-values.ts"
import { buildResult, computeStatus, extractJson, normaliseTest, parseExtraction, parseRange, parseValue } from "../lib/extraction.ts"
import { buildChatContext, healthStats, rangeGeometry, toViewTests } from "../lib/view-model.ts"
import { sampleResult } from "../lib/sample-report.ts"

const row = (test_name, value, unit, normal_range, status = "Unknown") => ({ test_name, value, unit, normal_range, status })
const view = (...rows) => toViewTests(buildResult(rows.map((r) => row(...r))).tests)

test("Indian digit grouping is read as one number", () => {
  assert.equal(parseValue("1,50,000"), 150000)
  assert.equal(parseValue("12,34,567"), 1234567)
  assert.equal(computeStatus("1,20,000", "1,50,000 - 4,10,000"), "Low")
})

test("a decimal comma is not mistaken for a thousands separator", () => {
  assert.equal(parseValue("4,5"), null)
  assert.equal(parseValue("0,123"), null)
  assert.equal(parseValue("990,00"), null)
})

test("signed ranges parse, and sex- or age-specific ranges are not guessed at", () => {
  assert.equal(computeStatus("-3", "-2 to +2"), "Low")
  for (const text of ["13-17 (male) 12-15 (female)", "M: 13-17 F: 12-15", "13-17 (M)", "0.5-1.0 children"]) {
    assert.equal(parseRange(text), null, text)
  }
})

test("a range printed for one sex or age is never applied to everyone", () => {
  const specific = [
    "12-15 F, 13-17 M", "12-15 F", "12-15F", "12-15F/13-17M", "12-15 M/F", "12-15 M / F", "3.4-7.0 M 2.4-6.0 F", "0-15 m, 0-20 f",
    "4.5-5.5 M/µL (M)", "12-15 g/dL F", "<15 F", "12-15 boys", "12-15 ♀", "1-10 1st trimester", "0-30 postmenopausal",
  ]
  for (const text of specific) assert.equal(parseRange(text), null, text)
  // Regression: a man with 12.5 was shown "Normal" from the women's range.
  assert.equal(computeStatus("12.5", "12-15 F, 13-17 M"), null)
  const labelled = normaliseTest(row("Hemoglobin", "12.5", "g/dL", "12-15 F, 13-17 M", "Low"))
  assert.equal(labelled.status, "Low")
  assert.equal(labelled.status_source, "reported")
  assert.equal(normaliseTest(row("Hemoglobin", "12.5", "g/dL", "12-15 F, 13-17 M")), null)
})

test("an M or F inside a unit is not a sex", () => {
  const units = ["M/uL", "M/µL", "M/mcL", "M/mm3", "fL", "mL/min/1.73 m²", "mL/min/1.73 m2", "mL/min/1.73m^2", "mL/min/1.73 m?", "mmol/L", "mm/1st hr", "µm", "10^3/µL"]
  for (const unit of units) assert.equal(parseRange(`4.5-5.5 ${unit}`)?.max, 5.5, unit)
})

test("a range is used only when it is the whole range", () => {
  // Regression: "0.5 - 4,5" was read as a maximum of 4, so 4.3 was "High".
  for (const text of ["0.5 - 4,5", "<4,5", "12-15-18", "<1:40", "12-15, 13-17", "70-100 fasting, 70-140 after food", "<20 deficient", "<30 deficient, 30-100 sufficient"]) {
    assert.equal(parseRange(text), null, text)
  }
  assert.equal(parseRange("<200 desirable, 200-239 borderline").max, 200)
  assert.equal(parseRange("70-100 mg/dL (fasting)").max, 100)
  assert.equal(parseRange("12.0-15.0.").max, 15)
})

test("results past the analyser's limit are decided only when every possible value agrees", () => {
  assert.equal(computeStatus("<0.01", "0.4-4.0"), "Low")
  assert.equal(computeStatus(">1000", "<60"), "High")
  assert.equal(computeStatus("<5", "<10"), "Normal")
  assert.equal(computeStatus("<20", "<10"), null)
  assert.equal(computeStatus(">3", "0.4-4.0"), null)
  assert.equal(computeStatus("≥1,000", "<60"), "High")
  assert.equal(computeStatus(">=60", "<=60"), null)
  assert.equal(computeStatus("<=12", "12-15"), null)
  assert.equal(computeStatus("<12", "12-15"), "Low")
})

test("flags and repeated units are split off the value", () => {
  assert.equal(normaliseTest(row("Hb", "12.5 L", "g/dL", "13-17")).value, "12.5")
  assert.equal(normaliseTest(row("Hb", "*12.5", "g/dL", "13-17")).status, "Low")
  assert.equal(normaliseTest(row("Hb", "12.5 g/dL", "g/dL", "13-17")).status, "Low")
})

test("a range with a lost decimal point drops the row instead of showing a false Low", () => {
  assert.equal(normaliseTest(row("Total RBC count", "5.2", "mill/cumm", "45-55")), null)
  assert.equal(normaliseTest(row("Total RBC count", "5.2", "mill/cumm", "4.5-5.5")).status, "Normal")
  const result = buildResult([row("Magnesium", "1.9", "mg/dL", "18-23"), row("Sodium", "140", "mmol/L", "135-145")])
  assert.equal(result.skipped, 1)
  assert.deepEqual(result.skipped_names, ["Magnesium"])
})

test("each status says whether it was computed or only reported", () => {
  assert.equal(normaliseTest(row("X", "1", "", "0-2", "High")).status_source, "computed")
  assert.equal(normaliseTest(row("X", "Positive", "", "", "High")).status_source, "reported")
})

test("bracketed prose before the payload does not hide the rows", () => {
  const raw = `As noted [1], here are the results:\n${JSON.stringify({ tests: [row("Sodium", "140", "mmol/L", "135-145")] })}`
  assert.equal(extractJson(raw).tests.length, 1)
  assert.equal(parseExtraction(raw).tests.length, 1)
})

test("similar analyte names are told apart", () => {
  const ids = {
    "HDL Cholesterol": "hdl", "Non-HDL Cholesterol": "lipid_derived", "Cholesterol Total": "cholesterol",
    "Mean Corpuscular Hemoglobin (MCH)": "mch", "MEAN CELL HAEMOGLOBIN CON, MCHC": "mchc", "Hemoglobin (Hb)": "hemoglobin",
    "Glycated Hemoglobin (HbA1c)": "hba1c", "Mean Platelet Volume": "platelet_index", "Total Leukocyte Count": "wbc",
    "Bilirubin Indirect": "bilirubin_indirect", "Bilirubin Direct": "bilirubin_direct", "Alkaline Phosphatase (ALP)": "alp",
    "Phosphorus": "phosphorus", "Calcium, ionized": "ionized_calcium",
  }
  for (const [name, id] of Object.entries(ids)) assert.equal(identifyAnalyte(name)?.id, id, name)
  assert.equal(identifyAnalyte("Urine Glucose"), null)
  assert.ok(CATEGORIES.includes(identifyAnalyte("TSH").category))
})

test("critical values are unit-aware and silent when the unit is unknown", () => {
  assert.equal(criticalLevel("Potassium", "8", "mEq/L"), "high")
  assert.equal(criticalLevel("Potassium", "6.5", "mmol/L"), null)
  assert.equal(criticalLevel("Sodium", "110", "mEq/L"), "low")
  assert.equal(criticalLevel("Glucose, Fasting", "5.5", "mmol/L"), null)
  assert.equal(criticalLevel("Glucose, Fasting", "30", "mmol/L"), "high")
  assert.equal(criticalLevel("Hemoglobin", "55", "g/L"), "low")
  for (const [value, unit] of [["15000", "cumm"], ["0.15", "lakhs/cumm"], ["15", "10^3/µL"], ["15", "x10⁹/L"]]) {
    assert.equal(criticalLevel("Platelet Count", value, unit), "low", unit)
  }
  assert.equal(criticalLevel("Platelet Count", "15", "furlongs"), null)
  assert.equal(criticalLevel("Potassium, Urine", "20", "mmol/L"), null)
})

test("a result past the analyser's limit is critical when every possible value is", () => {
  assert.equal(criticalLevel("Glucose, Fasting", ">600", "mg/dL"), "high")
  assert.equal(criticalLevel("Glucose, Fasting", "> 500", "mg/dL"), "high")
  assert.equal(criticalLevel("Glucose, Fasting", "≥500", "mg/dL"), null)
  assert.equal(criticalLevel("Glucose, Fasting", ">=501", "mg/dL"), "high")
  assert.equal(criticalLevel("Glucose, Fasting", ">400", "mg/dL"), null)
  assert.equal(criticalLevel("Glucose, Fasting", "<40", "mg/dL"), "low")
  assert.equal(criticalLevel("Glucose, Fasting", "<=40", "mg/dL"), null)
  assert.equal(criticalLevel("Potassium", ">8.0", "mEq/L"), "high")
  assert.equal(criticalLevel("Platelet Count", "<10", "10^3/µL"), "low")
  assert.equal(criticalLevel("Platelet Count", "<10,000", "cumm"), "low")
  // "<" below a high limit or ">" above a low one says nothing about danger.
  assert.equal(criticalLevel("Glucose, Fasting", "<600", "mg/dL"), null)
  assert.equal(criticalLevel("Platelet Count", ">10", "10^3/µL"), null)
  assert.equal(criticalLevel("Potassium", ">8.0", "furlongs"), null)
  assert.equal(criticalLevel("Potassium", "Positive", "mEq/L"), null)

  const normal = Array.from({ length: 30 }, (_, i) => [`T${i}`, "5", "", "0-10"])
  const tests = view(...normal, ["Glucose, Fasting", ">600 H", "mg/dL", "70-99"])
  assert.equal(tests.at(-1).critical, "high")
  assert.equal(tests.at(-1).direction, "high")
  assert.equal(healthStats(tests).label, "Needs Attention")
})

test("a critical value is High or Low even without a usable range, whatever the label says", () => {
  for (const label of ["Unknown", "Normal"]) {
    const result = normaliseTest(row("Hemoglobin", "5.0", "g/dL", "12-15 F, 13-17 M", label))
    assert.equal(result.status, "Low", label)
    assert.equal(result.critical, "low", label)
  }
})

test("an estimated average glucose is not a measured glucose", () => {
  for (const name of ["Estimated Average Glucose (eAG)", "Mean Blood Glucose"]) {
    assert.equal(identifyAnalyte(name).id, "average_glucose", name)
    assert.equal(criticalLevel(name, "510", "mg/dL"), null, name)
  }
  assert.equal(identifyAnalyte("Glucose, Fasting").id, "glucose")
})

test("albumin is recognised by its longer names, and not mistaken for related proteins", () => {
  for (const name of ["Albumin", "Serum Albumin", "Albumin, Serum"]) assert.equal(identifyAnalyte(name)?.id, "albumin", name)
  for (const name of ["Microalbumin", "Pre-albumin", "Albumin/Creatinine Ratio", "Albumin/Globulin Ratio", "Urine Albumin"]) {
    assert.notEqual(identifyAnalyte(name)?.id, "albumin", name)
  }
})

test("one-sided and grouped ranges reach the screen intact", () => {
  // Regression: the UI used to read "<1.20" as 0-100, so creatinine 5.17 was explained as too low.
  const [creatinine, wbc] = view(["Creatinine", "5.17", "mg/dL", "<1.20"], ["WBC", "12,000", "cumm", "4,000 – 11,000"])
  assert.deepEqual(creatinine.range, { min: null, max: 1.2 })
  assert.equal(creatinine.direction, "high")
  assert.equal(wbc.numericValue, 12000)
  assert.deepEqual(wbc.range, { min: 4000, max: 11000 })
  assert.equal(view(["Dengue NS1", "Positive", "", "", "High"])[0].value, "Positive")
})

test("range bars place the value on the correct side", () => {
  const [high, low, normal, none] = view(
    ["A", "250", "", "<200"], ["B", "30", "", ">40"], ["C", "14", "", "12-16"], ["D", "Positive", "", "Negative", "High"],
  ).map(rangeGeometry)
  assert.ok(high.start === 0 && high.marker > high.start + high.width)
  assert.ok(low.marker < low.start && low.start + low.width === 100)
  assert.ok(Math.abs(normal.marker - 50) < 1e-9)
  assert.equal(none, null)
})

test("borderline means in range but at the edge of it", () => {
  const status = (...r) => view(r)[0].status
  assert.equal(status("Platelet Count", "150000", "cumm", "150000 - 410000"), "borderline")
  assert.equal(status("Platelet Count", "320000", "cumm", "150000 - 410000"), "normal")
  assert.equal(status("Eosinophils", "0", "%", "0-6"), "normal")
  assert.equal(status("LDL", "99", "mg/dL", "<100"), "borderline")
  assert.equal(status("LDL", "101", "mg/dL", "<100"), "abnormal")
})

test("the health score follows its formula and never calls a critical report excellent", () => {
  const normal = Array.from({ length: 30 }, (_, i) => [`T${i}`, "5", "", "0-10"])
  assert.equal(healthStats(view(...normal)).score, 100)
  const stats = healthStats(view(...normal, ["Potassium", "8.0", "mmol/L", "3.5-5.1"]))
  assert.equal(stats.score, Math.round(((31 - 1.5) / 31) * 100))
  assert.equal(stats.label, "Needs Attention")
  assert.equal(healthStats([]).score, 100)
})

test("the assistant's context holds every row and names the unreadable ones", () => {
  const result = buildResult([row("Potassium", "8.0", "mmol/L", "3.5-5.1"), row("Ferritin", "", "", "")])
  const context = buildChatContext(result.tests, result.skipped_names)
  assert.match(context, /Potassium: 8\.0 mmol\/L \(High, critically high, reference 3\.5-5\.1\)/)
  assert.match(context, /could not be read: Ferritin/)
  const big = Array.from({ length: 150 }, () => normaliseTest(row("Mean Corpuscular Volume (MCV)", "87.75", "fL", "83 - 101")))
  assert.ok(buildChatContext(big).length < 20000)
})

test("the built-in sample exercises critical, abnormal and borderline results", () => {
  const { tests, skipped, sample } = sampleResult()
  assert.equal(sample, true)
  const stats = healthStats(toViewTests(tests))
  assert.equal(skipped, 0)
  assert.equal(stats.critical, 3)
  assert.ok(stats.borderline > 0 && stats.normal > 0)
  assert.ok(tests.every((t) => t.category !== "Other"))
})
