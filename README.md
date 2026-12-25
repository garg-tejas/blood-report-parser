# BloodParser

[![CI](https://github.com/garg-tejas/blood-report-parser/actions/workflows/ci.yml/badge.svg)](https://github.com/garg-tejas/blood-report-parser/actions/workflows/ci.yml)

Upload a lab report (PDF, PNG or JPEG) and get its blood-test parameters extracted, validated, categorised and visualised, with a context-aware assistant for follow-up questions.

**The idea:** a language model reads the report, but it does not get the last word. Deterministic code recomputes every High/Low/Normal, checks units and ranges, flags critical values, and refuses to show a row it cannot trust.

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind 4 · Framer Motion · Gemini (`@google/generative-ai`) · GLM-OCR (Z.ai) · Tesseract WebAssembly · FHIR R4 · Vercel

![Demo](./docs/media/demo.webp)

Live demo: [blood-parser.vercel.app](https://blood-parser.vercel.app/). To look around without a report or an API key, run it locally and choose **View a sample report**.

| CBC | CMP | Thyroid |
| --- | --- | --- |
| ![CBC sample](./sample%20reports/cbc-test.png) | ![CMP sample](./sample%20reports/cmp-test.png) | ![Thyroid sample](./sample%20reports/thyroid-profile-test.png) |

![Results for the built-in sample report, with a critical-value alert](./docs/media/sample-report.png)

## Extraction pipeline

```mermaid
flowchart LR
  F[PDF / PNG / JPEG] --> V[Vision mode<br/>Gemini]
  F --> O[OCR mode<br/>GLM-OCR + Gemini]
  F --> D[On-device mode<br/>Tesseract in the browser]
  V --> X[Validation<br/>lib/extraction.ts]
  O --> X
  D --> X
  X --> R[Results, assistant, exports]
  X --> S[Skipped rows, named to the user]
```

Two interchangeable paths run behind `POST /api/analyze`:

- **Vision mode (default):** the file goes to a Gemini multimodal model with a structured-JSON extraction prompt, a response schema and temperature 0.
- **OCR mode (passphrase-gated):** GLM-OCR layout parsing produces markdown and HTML tables, and a Gemini text model extracts the rows. OCR calls retry with exponential backoff on 429, 5xx and network errors. Gemini calls use the same policy, and a deadline stops retries from outliving the request.

A third path never calls the server:

- **On-device mode (images):** Tesseract runs as WebAssembly in a browser worker and a rule-based parser reads the table. The image is not uploaded, and the OCR assets are served by the app itself, not a CDN.

Whichever path ran, the output is treated as untrusted and validated in `lib/extraction.ts`:

- **Status is recomputed, not trusted.** Each row's value is compared with its reference range (`12-15`, `4,000 – 11,000`, `1,50,000 - 4,10,000`, `<5`, `>=3`, with exclusive and inclusive bounds). A computed High/Low/Normal overrides the model's label. The label is used only when the range or value cannot be compared, and is then marked "as reported, not checked". Rows with no trustworthy status are dropped and reported as `skipped`, by name, on the results page.
- **No guessing at whose range it is.** A range printed per sex or age (`12-15 F, 13-17 M`), a second range on the same row, or a range cut off by a decimal comma is never applied. The report's own flag is shown instead, or the row is skipped by name.
- **Lost decimal points are caught.** OCR reads `4.5 - 5.5` as `45-55`, which turns a normal result into a false "Low". For 13 common analytes, a range several times away from its usual magnitude for that unit is rejected.
- **Critical values are flagged.** Potassium, sodium, calcium, glucose, haemoglobin, haematocrit, platelets and white cells are checked against [Labcorp's published critical-call limits](https://www.labcorp.com/content/dam/labcorp/drupal/811850_DX_TL_Critical(Panic)Values011924_FINAL.pdf), with unit conversion. Results past the analyser's limit count too: `>600` glucose is critical, because every possible value is. An unknown unit gives no flag, never a guess.
- **Robust JSON extraction.** A string-aware balanced-brace scanner pulls the JSON out of fenced or chatty output, and truncated or invalid output maps to a specific user-facing error.
- **Schema coercion.** Names and values are required, fields are trimmed and length-bounded, and categories are checked against the fixed taxonomy.
- **Content-based upload checks.** Files are identified by magic bytes (`%PDF-`, PNG and JPEG signatures), not the client-declared type. Size is capped at 4 MB.

## Evaluation

`eval/ground-truth.json` holds 114 hand-labelled rows from the 13 bundled sample reports. `pnpm eval` scores extraction against them, field by field, and needs no key.

| On-device mode | Score |
| --- | --- |
| Row precision | 100% |
| Row recall | 89.5% |
| Rows with value, range, unit and status all correct | 86.0% |
| **Rows shown with a wrong High/Low/Normal** | **0 of 102** |

Before the decimal-point check, recall was 98.2% but six rows showed a false "Low". For medical output, a named gap is safer than a confident mistake.

Recomputing status also pays off on the source reports: four results in the samples are outside their printed range but carry no flag from the lab. All four are caught.

The samples share one lab template and the rules were developed against them, so read this as a regression benchmark, not as accuracy on unseen labs. A test reproduces the committed numbers on every push. `pnpm eval --mode vision` and `--mode ocr` score the model paths with your own keys.

## Security and privacy

- **No report data in logs.** Server logs carry only the error class, never filenames, OCR text or model output.
- **One OCR access gate.** `/api/verify-ocr` and the OCR branch of `/api/analyze` share `checkOcrPassphrase`: constant-time comparison over SHA-256 digests, so length is not leaked, and a per-IP lockout after a wrong guess.
- **Rate limits** on `/api/analyze` and `/api/chat` (per IP, configurable). The address is taken from the trusted end of `X-Forwarded-For`, so a forged header does not reset the limit. Limits are held in memory per server instance.
- **Prompt-injection fencing.** Report text, test data and the user's question sit inside delimited blocks that the prompts mark as data, not instructions. Each delimiter carries a random suffix, so the text cannot close its own block. Chat inputs are length-limited (2,000-character messages, 20,000-character context).
- **Safe output.** Report text is escaped in the print view and neutralised against spreadsheet formulas in CSV. Assistant replies cannot load images, which closes a common route for leaking data.
- **Generic error responses.** Failures return fixed messages and never the underlying exception text.
- **Where data goes.** Vision mode sends the file to Google Gemini. OCR mode sends it to Z.ai and the text to Gemini. Chat sends the results to Gemini. On-device extraction sends nothing.

## Application

- Biomarker cards grouped by clinical category, with a detail panel that updates on hover or click
- A weighted 0-100 health score, `(total − 1.5·abnormal − 0.5·borderline) / total`, with a radial gauge. Borderline means in range but within 2.5% of a limit, and a critical value always reads "Needs Attention"
- A slide-up chat assistant that receives the full report, the selected biomarker and the recent conversation
- Exports to PDF, CSV, JSON, print (with critical flags, unread rows and unchecked statuses marked), and an **HL7 FHIR R4** bundle with LOINC codes, for use in health-record software
- Responsive split-pane layout on desktop and a stacked layout on mobile
- Results persist in `localStorage` for 24 hours

## Quality gates

```bash
pnpm lint && pnpm exec tsc --noEmit && pnpm test && pnpm build
```

75 tests run offline with Node's built-in runner and need no keys or network. They cover range parsing, status computation, JSON extraction, row validation, upload sniffing, the OCR access gate and the rate limiter, plus the real API route handlers against a fake provider, critical values, exports and the evaluation itself. CI runs lint, type-check, tests, build and `pnpm audit --prod`.

## Setup

```bash
pnpm install
cp .env.example .env     # GEMINI_API_KEY is enough to start
pnpm dev                 # http://localhost:3000
```

The sample report and on-device mode work without any key. Add `ZAI_API_KEY` and `OCR_PASSPHRASE` to enable OCR mode. Optional: `GEMINI_TEXT_MODEL`, `GEMINI_VISION_MODEL`, `GEMINI_CHAT_MODEL`, `ANALYZE_RATE_LIMIT`, `CHAT_RATE_LIMIT`, `TRUSTED_PROXY_HOPS`.

## Layout

```
app/api/analyze          upload, extraction, validation
app/api/chat             report-grounded assistant
app/api/verify-ocr       passphrase check
lib/extraction.ts        range parsing, status computation, output validation
lib/analytes.ts          analyte recognition, LOINC codes, range plausibility
lib/critical-values.ts   critical limits and unit conversion
lib/view-model.ts        score, borderline rule, range bars, chat context
lib/table-parser.ts      rule-based reader for on-device mode
lib/fhir.ts              FHIR R4 export
lib/gemini.ts            Gemini calls and response schema
lib/prompts.ts           prompts and fencing
lib/upload.ts            content sniffing and size limit
lib/ocr-access.ts        passphrase gate and lockout
lib/glm-ocr.ts           GLM-OCR client with retry
components/              upload, results, insights, chat
eval/                    ground truth, scorer, committed results
tests/                   offline tests
```

## Notes

BloodParser is a reading aid, not a medical device, and does not replace a doctor. The bundled sample reports are fictional templates from Drlogy. LOINC codes are from [loinc.org](https://loinc.org), copyright Regenstrief Institute and the LOINC Committee, used under the [LOINC license](https://loinc.org/license/).
