import type { jsPDF } from "jspdf"
import { summarise, type AnalysisResult, type BloodTest } from "./extraction.ts"
import { toFhirBundle } from "./fhir.ts"

export type ReportData = Pick<AnalysisResult, "tests" | "skipped" | "skipped_names">

type Rgb = [number, number, number]

const today = () => new Date().toISOString().split("T")[0]

function download(content: string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

/** Quotes a CSV cell; text a spreadsheet would run as a formula is prefixed so it stays text. */
function csvCell(value: string): string {
  const formula = /^[=+\-@\t\r]/.test(value) && !/^[-+]?\d+(?:\.\d+)?$/.test(value)
  return `"${(formula ? `'${value}` : value).replace(/"/g, '""')}"`
}

export function generateCSV(data: ReportData): string {
  const headers = ["Test Name", "Value", "Unit", "Normal Range", "Status", "Critical", "Status Source", "Category"]
  const rows = data.tests.map((t) => [t.test_name, t.value, t.unit, t.normal_range, t.status, t.critical ?? "", t.status_source, t.category])
  const unnamed = Array<string>(Math.max(0, data.skipped - data.skipped_names.length)).fill("(name not readable)")
  for (const name of [...data.skipped_names, ...unnamed]) rows.push([name, "", "", "", "Not read", "", "", ""])
  return [headers.join(","), ...rows.map((row) => row.map(csvCell).join(","))].join("\n")
}

export function downloadCSV(data: ReportData, filename = "blood-report") {
  // The byte-order mark makes Excel read the file as UTF-8, so "µIU/mL" survives.
  download(`\ufeff${generateCSV(data)}`, "text/csv;charset=utf-8;", `${filename}-${today()}.csv`)
}

export function downloadJSON(data: ReportData, filename = "blood-report") {
  download(JSON.stringify({ tests: data.tests, skipped: data.skipped, skipped_names: data.skipped_names }, null, 2), "application/json", `${filename}-${today()}.json`)
}

export function downloadFHIR(data: ReportData, filename = "blood-report") {
  download(JSON.stringify(toFhirBundle(data.tests), null, 2), "application/fhir+json", `${filename}-${today()}.fhir.json`)
}

/** Report text comes from an uploaded document, so it is escaped before it becomes HTML. */
export function escapeHtml(value: string): string {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }
  return value.replace(/[&<>"']/g, (ch) => entities[ch])
}

/** The built-in PDF fonts cover Latin-1 only; map the symbols lab reports use. */
export function pdfText(value: string): string {
  return value.replace(/≤/g, "<=").replace(/≥/g, ">=").replace(/[–—−]/g, "-").replace(/μ/g, "µ").replace(/⁹/g, "^9")
}

function byCategory(tests: BloodTest[]): [string, BloodTest[]][] {
  const groups: Record<string, BloodTest[]> = {}
  for (const test of tests) (groups[test.category] ??= []).push(test)
  return Object.entries(groups)
}

/** Status as printed in a document: the critical flag first, and an asterisk when only the lab's own label backs it. */
function statusText(test: BloodTest): string {
  return `${test.critical ? `Critical ${test.critical}` : test.status}${test.status_source === "reported" ? "*" : ""}`
}

/** What a reader of the printed page must not miss: urgent results, rows left out, and unchecked statuses. */
function notices({ tests, skipped, skipped_names }: ReportData): { text: string; urgent: boolean }[] {
  const out: { text: string; urgent: boolean }[] = []
  const critical = tests.filter((t) => t.critical)
  if (critical.length > 0) {
    const list = critical.map((t) => `${`${t.test_name} ${t.value} ${t.unit}`.trim()} (critically ${t.critical})`).join(", ")
    out.push({ urgent: true, text: `Contact a doctor now: ${list}. Labs phone results like this through as urgent. Check against your original report and seek medical advice today.` })
  }
  if (skipped > 0) {
    const names = skipped_names.length > 0 ? `: ${skipped_names.join(", ")}` : ""
    out.push({ urgent: false, text: `Not in this report because they could not be read reliably (${skipped} row${skipped > 1 ? "s" : ""})${names}. Check your original report.` })
  }
  if (tests.some((t) => t.status_source === "reported")) {
    out.push({ urgent: false, text: "* Status as printed by the lab. It could not be checked against a reference range." })
  }
  return out
}

export async function generatePDF(data: ReportData): Promise<jsPDF> {
  const { jsPDF } = await import("jspdf")
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4"
  })

  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 20
  const contentWidth = pageWidth - margin * 2
  let y = margin

  const primaryColor: Rgb = [139, 58, 74] // #8B3A4A
  const textColor: Rgb = [51, 51, 51]
  const mutedColor: Rgb = [128, 128, 128]
  const successColor: Rgb = [34, 139, 34]
  const dangerColor: Rgb = [178, 34, 34]
  const warningColor: Rgb = [184, 134, 11]

  doc.setFillColor(...primaryColor)
  doc.rect(0, 0, pageWidth, 35, "F")

  doc.setTextColor(255, 255, 255)
  doc.setFontSize(24)
  doc.setFont("helvetica", "bold")
  doc.text("Blood Report Analysis", margin, 20)

  doc.setFontSize(10)
  doc.setFont("helvetica", "normal")
  doc.text(`Generated by BloodParser on ${new Date().toLocaleDateString()}`, margin, 28)

  y = 45

  doc.setTextColor(...textColor)
  doc.setFontSize(14)
  doc.setFont("helvetica", "bold")
  doc.text("Summary", margin, y)
  y += 8

  const summary = summarise(data.tests)
  const boxWidth = (contentWidth - 10) / 3
  const boxHeight = 20
  const summaryBox = (index: number, label: string, count: number, fill: Rgb, color: Rgb, labelColor = color) => {
    const x = margin + (boxWidth + 5) * index
    doc.setFillColor(...fill)
    doc.roundedRect(x, y, boxWidth, boxHeight, 3, 3, "F")
    doc.setFontSize(16)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(...color)
    doc.text(String(count), x + boxWidth / 2, y + 10, { align: "center" })
    doc.setFontSize(8)
    doc.setTextColor(...labelColor)
    doc.text(label, x + boxWidth / 2, y + 16, { align: "center" })
  }
  summaryBox(0, "Total Tests", summary.total, [240, 240, 240], textColor, mutedColor)
  summaryBox(1, "Normal", summary.normal, [220, 252, 231], successColor)
  summaryBox(2, "Attention", summary.abnormal, [254, 226, 226], dangerColor)

  y += boxHeight + 8

  doc.setFontSize(9)
  for (const { text, urgent } of notices(data)) {
    doc.setFont("helvetica", urgent ? "bold" : "normal")
    doc.setTextColor(...(urgent ? dangerColor : textColor))
    for (const line of doc.splitTextToSize(pdfText(text), contentWidth) as string[]) {
      if (y > pageHeight - 20) {
        doc.addPage()
        y = margin
      }
      doc.text(line, margin, y)
      y += 4.5
    }
    y += 3
  }
  y += 7

  /** Text cut to its column, with an ellipsis, so cells never overlap. */
  const fit = (value: string, width: number) => {
    let out = pdfText(value)
    if (doc.getTextWidth(out) <= width - 2) return out
    while (out && doc.getTextWidth(`${out}...`) > width - 2) out = out.slice(0, -1)
    return `${out}...`
  }

  const colWidths = [contentWidth * 0.35, contentWidth * 0.15, contentWidth * 0.15, contentWidth * 0.2, contentWidth * 0.15]

  const tableHeader = (title: string) => {
    doc.setFillColor(248, 248, 248)
    doc.rect(margin, y, contentWidth, 8, "F")
    doc.setTextColor(...primaryColor)
    doc.setFontSize(11)
    doc.setFont("helvetica", "bold")
    doc.text(title, margin + 3, y + 5.5)
    y += 12

    doc.setFillColor(245, 245, 245)
    doc.rect(margin, y, contentWidth, 7, "F")
    doc.setTextColor(...mutedColor)
    doc.setFontSize(8)
    doc.setFont("helvetica", "bold")
    let x = margin + 3
    ;["Test Name", "Value", "Unit", "Normal Range", "Status"].forEach((header, i) => {
      doc.text(header, x, y + 5)
      x += colWidths[i]
    })
    y += 10
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
  }

  for (const [category, tests] of byCategory(data.tests)) {
    if (y > pageHeight - 50) {
      doc.addPage()
      y = margin
    }
    tableHeader(category)

    for (const [index, test] of tests.entries()) {
      if (y > pageHeight - 20) {
        doc.addPage()
        y = margin
        tableHeader(`${category} (continued)`)
      }

      if (index % 2 === 0) {
        doc.setFillColor(252, 252, 252)
        doc.rect(margin, y - 3, contentWidth, 8, "F")
      }

      let x = margin + 3
      doc.setTextColor(...textColor)

      doc.text(fit(test.test_name, colWidths[0]), x, y + 2)
      x += colWidths[0]

      doc.setFont("helvetica", "bold")
      doc.text(fit(test.value, colWidths[1]), x, y + 2)
      doc.setFont("helvetica", "normal")
      x += colWidths[1]

      doc.setTextColor(...mutedColor)
      doc.text(fit(test.unit || "-", colWidths[2]), x, y + 2)
      x += colWidths[2]

      doc.text(fit(test.normal_range || "-", colWidths[3]), x, y + 2)
      x += colWidths[3]

      const alarming = test.critical || test.status === "High"
      doc.setTextColor(...(alarming ? dangerColor : test.status === "Low" ? warningColor : successColor))
      doc.setFont("helvetica", "bold")
      doc.text(statusText(test), x, y + 2)
      doc.setFont("helvetica", "normal")

      y += 8
    }

    y += 8
  }

  const footerY = pageHeight - 15
  doc.setTextColor(...mutedColor)
  doc.setFontSize(8)
  doc.text(
    "This report is for informational purposes only. Please consult your healthcare provider for medical advice.",
    pageWidth / 2,
    footerY,
    { align: "center" }
  )
  doc.text(
    "Generated by BloodParser - https://blood-parser.vercel.app",
    pageWidth / 2,
    footerY + 5,
    { align: "center" }
  )

  return doc
}

export async function downloadPDF(data: ReportData, filename = "blood-report") {
  const doc = await generatePDF(data)
  doc.save(`${filename}-${today()}.pdf`)
}

/** The printable page. Every value from the report is escaped. */
export function buildPrintHtml(data: ReportData): string {
  const styles = `
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #333; padding: 40px; }
      .header { background: linear-gradient(135deg, #8B3A4A, #C9756C); color: white; padding: 24px; margin: -40px -40px 24px; }
      .header h1 { font-size: 24px; margin-bottom: 4px; }
      .header p { font-size: 12px; opacity: 0.9; }
      .summary { display: flex; gap: 16px; margin-bottom: 24px; }
      .summary-box { flex: 1; padding: 16px; border-radius: 8px; text-align: center; }
      .summary-box.total { background: #f5f5f5; }
      .summary-box.normal { background: #dcfce7; color: #166534; }
      .summary-box.abnormal { background: #fee2e2; color: #991b1b; }
      .summary-box .value { font-size: 28px; font-weight: bold; }
      .summary-box .label { font-size: 12px; opacity: 0.8; }
      .category { margin-bottom: 24px; }
      .category-header { background: #f8f8f8; padding: 8px 12px; font-weight: 600; color: #8B3A4A; margin-bottom: 8px; border-radius: 4px; }
      table { width: 100%; border-collapse: collapse; font-size: 12px; }
      th { background: #f5f5f5; padding: 8px; text-align: left; font-weight: 600; color: #666; }
      td { padding: 8px; border-bottom: 1px solid #eee; }
      tr:nth-child(even) { background: #fafafa; }
      .status { font-weight: 600; padding: 2px 8px; border-radius: 4px; }
      .status.Normal { color: #166534; background: #dcfce7; }
      .status.High { color: #991b1b; background: #fee2e2; }
      .status.Low { color: #92400e; background: #fef3c7; }
      .status.critical { color: white; background: #991b1b; }
      .notice { font-size: 12px; margin-bottom: 12px; }
      .notice.urgent { padding: 12px; border: 2px solid #991b1b; border-radius: 8px; color: #991b1b; font-weight: 600; }
      .footer { margin-top: 32px; padding-top: 16px; border-top: 1px solid #eee; font-size: 10px; color: #666; text-align: center; }
      @media print { body { padding: 20px; } .header { margin: -20px -20px 20px; } }
    </style>
  `

  const summary = summarise(data.tests)

  const categoriesHTML = byCategory(data.tests).map(([category, tests]) => `
    <div class="category">
      <div class="category-header">${escapeHtml(category)}</div>
      <table>
        <thead>
          <tr>
            <th>Test Name</th>
            <th>Value</th>
            <th>Unit</th>
            <th>Normal Range</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${tests.map(test => `
            <tr>
              <td>${escapeHtml(test.test_name)}</td>
              <td><strong>${escapeHtml(test.value)}</strong></td>
              <td>${escapeHtml(test.unit || '-')}</td>
              <td>${escapeHtml(test.normal_range || '-')}</td>
              <td><span class="status ${test.critical ? "critical" : test.status}">${statusText(test)}</span></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `).join('')

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <title>Blood Report - BloodParser</title>
        ${styles}
      </head>
      <body>
        <div class="header">
          <h1>Blood Report Analysis</h1>
          <p>Generated by BloodParser on ${new Date().toLocaleDateString()}</p>
        </div>

        <div class="summary">
          <div class="summary-box total">
            <div class="value">${summary.total}</div>
            <div class="label">Total Tests</div>
          </div>
          <div class="summary-box normal">
            <div class="value">${summary.normal}</div>
            <div class="label">Normal</div>
          </div>
          <div class="summary-box abnormal">
            <div class="value">${summary.abnormal}</div>
            <div class="label">Attention</div>
          </div>
        </div>

        ${notices(data).map(({ text, urgent }) => `<p class="notice${urgent ? " urgent" : ""}">${escapeHtml(text)}</p>`).join("")}

        ${categoriesHTML}

        <div class="footer">
          <p>This report is for informational purposes only. Please consult your healthcare provider for medical advice.</p>
          <p style="margin-top: 4px;">Generated by BloodParser</p>
        </div>

        <script>window.onload = () => window.print();</script>
      </body>
    </html>
  `
}

/** Opens the printable page in a new tab; throws when the browser blocks it. */
export function openPrintView(data: ReportData) {
  const printWindow = window.open("", "_blank")
  if (!printWindow) throw new Error("Your browser blocked the print page. Allow pop-ups for this site and try again.")
  printWindow.document.write(buildPrintHtml(data))
  printWindow.document.close()
}
