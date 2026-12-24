/** Copies the Tesseract worker, WebAssembly core and English data into public/ocr for on-device mode. */
import { copyFileSync, mkdirSync, readdirSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"

const require = createRequire(import.meta.url)
const packageDir = (name) => path.dirname(require.resolve(`${name}/package.json`))
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "ocr")
mkdirSync(out, { recursive: true })

const copy = (dir, file) => copyFileSync(path.join(dir, file), path.join(out, file))

copy(path.join(packageDir("tesseract.js"), "dist"), "worker.min.js")
copy(path.join(packageDir("@tesseract.js-data/eng"), "4.0.0_best_int"), "eng.traineddata.gz")

// The worker picks the build that matches the browser's SIMD support.
const core = packageDir("tesseract.js-core")
for (const file of readdirSync(core)) if (/-lstm\.wasm\.js$/.test(file)) copy(core, file)
