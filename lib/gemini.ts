import "server-only"
import { GoogleGenerativeAI, SchemaType, type Part, type ResponseSchema } from "@google/generative-ai"
import { CATEGORIES } from "./analytes.ts"
import { CHAT_INSTRUCTIONS, EXTRACTION_INSTRUCTIONS, buildTextExtractionPrompt } from "./prompts.ts"
import { withRetry } from "./retry.ts"

const TIMEOUT_MS = 45_000

const string = { type: SchemaType.STRING } as const

const EXTRACTION_SCHEMA: ResponseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    tests: {
      type: SchemaType.ARRAY,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          test_name: string,
          value: string,
          unit: string,
          normal_range: string,
          status: { type: SchemaType.STRING, format: "enum", enum: ["Normal", "High", "Low", "Unknown"] },
          category: { type: SchemaType.STRING, format: "enum", enum: [...CATEGORIES] },
        },
        required: ["test_name", "value", "unit", "normal_range", "status", "category"],
      },
    },
  },
  required: ["tests"],
}

export const isGeminiConfigured = () => Boolean(process.env.GEMINI_API_KEY)

async function generate(
  model: string,
  systemInstruction: string,
  parts: (string | Part)[],
  deadline: number,
  json: boolean,
): Promise<string> {
  const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "")
  const generationConfig = json
    ? { temperature: 0, responseMimeType: "application/json", responseSchema: EXTRACTION_SCHEMA }
    : undefined
  return withRetry(
    async () => {
      const timeout = Math.max(1, Math.min(TIMEOUT_MS, deadline - Date.now()))
      const generator = client.getGenerativeModel({ model, systemInstruction, generationConfig }, { timeout })
      return (await generator.generateContent(parts)).response.text()
    },
    { deadline },
  )
}

/** Vision mode: the uploaded file goes straight to a multimodal model. */
export function extractFromFile(base64: string, mimeType: string, deadline: number): Promise<string> {
  const model = process.env.GEMINI_VISION_MODEL || "gemini-flash-latest"
  const parts = ["Extract the blood test results from this report.", { inlineData: { data: base64, mimeType } }]
  return generate(model, EXTRACTION_INSTRUCTIONS, parts, deadline, true)
}

/** OCR mode: a text model reads the rows out of the OCR markdown. */
export function extractFromText(markdown: string, deadline: number): Promise<string> {
  const model = process.env.GEMINI_TEXT_MODEL || "gemini-flash-latest"
  return generate(model, EXTRACTION_INSTRUCTIONS, [buildTextExtractionPrompt(markdown)], deadline, true)
}

export function answerQuestion(prompt: string, deadline: number): Promise<string> {
  const model = process.env.GEMINI_CHAT_MODEL || "gemini-flash-latest"
  return generate(model, CHAT_INSTRUCTIONS, [prompt], deadline, false)
}
