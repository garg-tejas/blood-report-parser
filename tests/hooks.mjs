/** Lets plain Node run the Next.js route handlers: "@/" paths, "next/server" and "server-only". */
import { existsSync } from "node:fs"

const root = new URL("../", import.meta.url)

export function resolve(specifier, context, next) {
  if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true }
  if (specifier === "next/server") return next("next/server.js", context)
  if (specifier.startsWith("@/")) {
    const url = new URL(`${specifier.slice(2)}.ts`, root)
    if (existsSync(url)) return next(url.href, context)
  }
  return next(specifier, context)
}
