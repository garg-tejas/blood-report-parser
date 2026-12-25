"use client"

import { useEffect, useState } from "react"
import { Lock, Eye, EyeOff } from "lucide-react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

interface OcrUnlockDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onUnlocked: (passphrase: string) => void
}

const COOLDOWN_STORAGE_KEY = "ocrCooldownUntil"

/** Epoch milliseconds until which the server refuses this browser. Storage can be blocked; the server still enforces the lockout. */
function storedCooldown(): number {
  try {
    return Number(window.sessionStorage.getItem(COOLDOWN_STORAGE_KEY)) || 0
  } catch {
    return 0
  }
}

function storeCooldown(until: number) {
  try {
    window.sessionStorage.setItem(COOLDOWN_STORAGE_KEY, String(until))
  } catch {
    // The countdown on screen still runs.
  }
}

export function OcrUnlockDialog({ open, onOpenChange, onUnlocked }: OcrUnlockDialogProps) {
  const [passphrase, setPassphrase] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cooldownSeconds, setCooldownSeconds] = useState(0)
  const [showPassword, setShowPassword] = useState(false)

  // Hydrate cooldown from sessionStorage (client-only)
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const remaining = storedCooldown() - Date.now()
    if (remaining > 0) setCooldownSeconds(Math.ceil(remaining / 1000))
  }, [])
  /* eslint-enable react-hooks/set-state-in-effect */

  // Countdown effect
  useEffect(() => {
    if (cooldownSeconds <= 0) return
    const id = window.setTimeout(() => setCooldownSeconds(cooldownSeconds - 1), 1000)
    return () => window.clearTimeout(id)
  }, [cooldownSeconds])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting || cooldownSeconds > 0) return

    setIsSubmitting(true)
    setError(null)

    try {
      const res = await fetch("/api/verify-ocr", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ passphrase }),
      })

      const data = await res.json().catch(() => ({}))

      if (res.ok && data.valid) {
        onUnlocked(passphrase)
        setPassphrase("")
        onOpenChange(false)
        return
      }

      if (res.status >= 500) {
        setError(data.error || "Failed to verify the passphrase. Please try again.")
        return
      }

      const retryAfter = typeof data.retryAfter === "number" ? data.retryAfter : 60
      storeCooldown(Date.now() + retryAfter * 1000)
      setCooldownSeconds(retryAfter)

      setError("Incorrect passphrase. Please wait before trying again.")
    } catch (err) {
      console.error("[OcrUnlockDialog] Verification error:", err)
      setError("Failed to verify the passphrase. Please try again.")
    } finally {
      setIsSubmitting(false)
    }
  }

  const isDisabled = isSubmitting || cooldownSeconds > 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Lock className="w-4 h-4" />
            OCR mode
          </DialogTitle>
          <DialogDescription>
            Enter the passphrase to read reports with GLM-OCR. The file goes to Z.ai and its text to Google Gemini.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="relative">
            <Input
              type={showPassword ? "text" : "password"}
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Passphrase"
              disabled={isDisabled}
              aria-invalid={!!error}
              className="pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              disabled={isDisabled}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
          {cooldownSeconds > 0 && (
            <p className="text-xs text-muted-foreground">
              Try again in {cooldownSeconds}
              s
            </p>
          )}

          <DialogFooter>
            <Button
              type="submit"
              disabled={isDisabled || !passphrase.trim()}
            >
              {cooldownSeconds > 0 ? "Locked" : isSubmitting ? "Checking..." : "Enable"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

