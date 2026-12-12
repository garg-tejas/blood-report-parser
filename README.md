# BloodParser

Upload a lab report (PDF, PNG or JPEG) and get its blood-test parameters extracted, validated, categorised and visualised, with a context-aware assistant for follow-up questions.

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind 4 · Framer Motion · Gemini (`@google/generative-ai`) · GLM-OCR (Z.ai) · Vercel

![Demo](./docs/media/demo.webp)

Live demo: [blood-parser.vercel.app](https://blood-parser.vercel.app/)

| CBC | CMP | Thyroid |
| --- | --- | --- |
| ![CBC sample](./sample%20reports/cbc-test.png) | ![CMP sample](./sample%20reports/cmp-test.png) | ![Thyroid sample](./sample%20reports/thyroid-profile-test.png) |

## Extraction pipeline

Two interchangeable paths run behind `POST /api/analyze`:

- **Vision mode (default):** the file goes to a Gemini multimodal model with a structured-JSON extraction prompt.
- **OCR mode (passphrase-gated):** GLM-OCR layout parsing produces markdown and HTML tables, and a Gemini text model extracts the rows. OCR calls retry with exponential backoff on 429, 5xx and network errors.

Whichever path ran, the model's output is treated as untrusted and validated in `lib/extraction.ts`:

- **Status is recomputed, not trusted.** Each row's value is compared with its reference range (`12-15`, `4,000 – 11,000`, `<5`, `>=3`, with exclusive and inclusive bounds). A computed High/Low/Normal overrides the model's label. The label is used only when the range or value is non-numeric, and rows with no trustworthy status are dropped and reported as `skipped`.
- **Robust JSON extraction.** A string-aware balanced-brace scanner pulls the JSON out of fenced or chatty output, and truncated or invalid output maps to a specific user-facing error.
- **Schema coercion.** Names and values are required, fields are trimmed and length-bounded, and categories are checked against the fixed taxonomy.
- **Content-based upload checks.** Files are identified by magic bytes (`%PDF-`, PNG and JPEG signatures), not the client-declared type. Size is capped at 4 MB.

## Security and privacy

- **No report data in logs.** Server logs carry only the error class, never filenames, OCR text or model output.
- **One OCR access gate.** `/api/verify-ocr` and the OCR branch of `/api/analyze` share `checkOcrPassphrase`: constant-time comparison over SHA-256 digests, so length is not leaked, and a per-IP lockout after a wrong guess.
- **Rate limits** on `/api/analyze` and `/api/chat` (per IP, configurable).
- **Prompt-injection fencing.** Report text, test data and the user's question sit inside delimited blocks that the prompts mark as data, not instructions. Chat inputs are length-limited (2,000-character messages, 20,000-character context).
- **Generic error responses.** Failures return fixed messages and never the underlying exception text.

## Application

- Biomarker cards grouped by clinical category, with a detail panel that updates on hover or click
- A weighted 0-100 health score, `(total − 1.5·abnormal − 0.5·borderline) / total`, with a radial gauge
- A slide-up chat assistant that receives the full report and the selected biomarker
- Responsive split-pane layout on desktop and a stacked layout on mobile
- Results persist in `localStorage` for 24 hours

## Quality gates

```bash
pnpm lint && pnpm exec tsc --noEmit && pnpm test && pnpm build
```

20 tests run offline with Node's built-in runner and need no keys or network. They cover range parsing, status computation, JSON extraction, row validation, upload sniffing, the OCR access gate and the rate limiter. CI runs lint, type-check, tests and `pnpm audit --prod`.

## Setup

```bash
pnpm install
cp .env.example .env     # GEMINI_API_KEY is enough to start
pnpm dev                 # http://localhost:3000
```

Add `ZAI_API_KEY` and `OCR_PASSPHRASE` to enable OCR mode. Optional: `GEMINI_TEXT_MODEL`, `GEMINI_VISION_MODEL`, `GEMINI_CHAT_MODEL`, `ANALYZE_RATE_LIMIT`, `CHAT_RATE_LIMIT`.

## Layout

```
app/api/analyze     upload, extraction, validation
app/api/chat        report-grounded assistant
app/api/verify-ocr  passphrase check
lib/extraction.ts   range parsing, status computation, output validation
lib/upload.ts       content sniffing and size limit
lib/ocr-access.ts   passphrase gate and lockout
lib/glm-ocr.ts      GLM-OCR client with retry
components/         upload, results, insights, chat
tests/              offline tests
```
