/** Scores extracted rows against hand-labelled ones. Pure; used by run.mjs and the tests. */

const tokens = (s) => new Set(s.toLowerCase().match(/[a-z0-9]+/g) ?? [])

/** Dice overlap of name tokens, so "AST" still pairs with "AST (SGOT)". */
function similarity(a, b) {
  const x = tokens(a)
  const y = tokens(b)
  const shared = [...x].filter((t) => y.has(t)).length
  return (2 * shared) / (x.size + y.size || 1)
}

const MIN_SIMILARITY = 0.5

/** One-to-one pairing, best names first. Values play no part, so a wrong value cannot hide. */
export function pairRows(expected, actual) {
  const candidates = expected.flatMap((e, i) => actual.map((a, j) => ({ i, j, s: similarity(e.test_name, a.test_name) })))
  candidates.sort((a, b) => b.s - a.s || a.i - b.i || a.j - b.j)
  const pairs = new Map()
  const used = new Set()
  for (const { i, j, s } of candidates) {
    if (s < MIN_SIMILARITY || pairs.has(i) || used.has(j)) continue
    pairs.set(i, j)
    used.add(j)
  }
  return pairs
}

const number = (s) => Number(String(s).replace(/(\d),(?=\d{3}\b)/g, "$1"))
const sameValue = (a, b) => String(a).trim() === String(b).trim() || number(a) === number(b)
const rangeKey = (s) =>
  s
    .replace(/[–—−]/g, "-")
    .replace(/\s+/g, "")
    .replace(/\d+(?:\.\d+)?/g, (n) => String(Number(n)))
const unitKey = (s) => s.toLowerCase().replace(/[µμ]/g, "u").replace(/[\s.²2]/g, "")

const FIELDS = {
  value: (e, a) => sameValue(e.value, a.value),
  range: (e, a) => rangeKey(e.normal_range) === rangeKey(a.normal_range),
  unit: (e, a) => unitKey(e.unit) === unitKey(a.unit),
  status: (e, a) => e.status === a.status,
}

/** `reports` maps a file name to { expected, actual }. Field accuracy counts a missed row as wrong. */
export function score(reports) {
  const total = { expected: 0, actual: 0, matched: 0, value: 0, range: 0, unit: 0, status: 0, correct: 0, wrongStatus: 0 }
  const errors = []
  for (const [file, { expected, actual }] of Object.entries(reports)) {
    const pairs = pairRows(expected, actual)
    total.expected += expected.length
    total.actual += actual.length
    total.matched += pairs.size
    expected.forEach((e, i) => {
      if (!pairs.has(i)) {
        errors.push({ file, test: e.test_name, problem: "missed" })
        return
      }
      const a = actual[pairs.get(i)]
      const wrong = Object.keys(FIELDS).filter((f) => !FIELDS[f](e, a))
      for (const f of Object.keys(FIELDS)) if (!wrong.includes(f)) total[f]++
      if (wrong.includes("status")) total.wrongStatus++
      if (wrong.length === 0) total.correct++
      else {
        const got = { value: a.value, range: a.normal_range, unit: a.unit, status: a.status }
        errors.push({ file, test: e.test_name, problem: wrong.map((f) => `${f} "${got[f]}"`).join(", ") })
      }
    })
  }
  const rate = (n, d) => (d ? Math.round((n / d) * 1000) / 1000 : 0)
  return {
    reports: Object.keys(reports).length,
    rows: total.expected,
    recall: rate(total.matched, total.expected),
    precision: rate(total.matched, total.actual),
    value: rate(total.value, total.expected),
    range: rate(total.range, total.expected),
    unit: rate(total.unit, total.expected),
    status: rate(total.status, total.expected),
    row_exact: rate(total.correct, total.expected),
    /** Rows shown to the user with a wrong High/Low/Normal; the error that matters most. */
    wrong_status_shown: total.wrongStatus,
    errors,
  }
}
