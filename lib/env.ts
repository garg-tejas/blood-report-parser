/** A positive integer from the environment; anything else falls back, so a typo cannot disable a limit. */
export function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : fallback
}
