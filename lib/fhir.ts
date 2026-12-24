/** Exports validated rows as an HL7 FHIR R4 Bundle: one DiagnosticReport with an Observation per result. */

import { identifyAnalyte } from "./analytes.ts"
import { parseRange, parseValue, type BloodTest } from "./extraction.ts"

const LOINC = "http://loinc.org"
const INTERPRETATION = "http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation"
const CATEGORY = "http://terminology.hl7.org/CodeSystem/observation-category"

/** A LOINC code only when the printed unit is in the family that code is defined for. */
export function loincFor(name: string, unit: string): string | null {
  const loinc = identifyAnalyte(name)?.loinc
  return loinc && loinc.unit.test(unit.replace(/\s+/g, "")) ? loinc.code : null
}

function interpretation(test: BloodTest) {
  const code = test.critical ? (test.critical === "high" ? "HH" : "LL") : { Normal: "N", High: "H", Low: "L" }[test.status]
  return [{ coding: [{ system: INTERPRETATION, code }] }]
}

function observation(test: BloodTest) {
  const quantity = (value: number) => (test.unit ? { value, unit: test.unit } : { value })
  const number = parseValue(test.value)
  const censored = test.value.match(/^([<>])\s*(\d+(?:\.\d+)?)$/)
  const loinc = loincFor(test.test_name, test.unit)
  const range = parseRange(test.normal_range)

  return {
    resourceType: "Observation",
    // Read by software and not yet confirmed by a person.
    status: "preliminary",
    category: [{ coding: [{ system: CATEGORY, code: "laboratory" }] }],
    code: { ...(loinc && { coding: [{ system: LOINC, code: loinc }] }), text: test.test_name },
    ...(number !== null
      ? { valueQuantity: quantity(number) }
      : censored
        ? { valueQuantity: { ...quantity(Number(censored[2])), comparator: censored[1] } }
        : { valueString: test.value }),
    interpretation: interpretation(test),
    ...(test.normal_range && {
      referenceRange: [
        {
          ...(range?.min != null && { low: quantity(range.min) }),
          ...(range?.max != null && { high: quantity(range.max) }),
          text: test.normal_range,
        },
      ],
    }),
  }
}

export function toFhirBundle(tests: BloodTest[], uuid: () => string = () => crypto.randomUUID()) {
  const observations = tests.map((test) => ({ fullUrl: `urn:uuid:${uuid()}`, resource: observation(test) }))
  const report = {
    resourceType: "DiagnosticReport",
    status: "preliminary",
    code: { coding: [{ system: LOINC, code: "11502-2" }], text: "Laboratory report" },
    result: observations.map(({ fullUrl }) => ({ reference: fullUrl })),
  }
  return {
    resourceType: "Bundle",
    type: "collection",
    entry: [{ fullUrl: `urn:uuid:${uuid()}`, resource: report }, ...observations],
  }
}
