"use client"

import type React from "react"
import { useState, useRef } from "react"
import { motion, AnimatePresence } from "framer-motion"
import type { AnalysisResult } from "@/lib/extraction"
import { MAX_UPLOAD_BYTES } from "@/lib/upload"
import { Upload, FileText, Activity } from "lucide-react"

interface UploadZoneProps {
  onUploadComplete: (data: AnalysisResult) => void
  /** Set when OCR mode is on. */
  ocrPassphrase: string
}

const ACCEPTED_TYPES = ["application/pdf", "image/png", "image/jpeg"]

export default function UploadZone({ onUploadComplete, ocrPassphrase }: UploadZoneProps) {
  const [isDragging, setIsDragging] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [fileName, setFileName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [onDevice, setOnDevice] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const processFile = async (file: File) => {
    setIsProcessing(true)
    setFileName(file.name)
    setError(null)

    if (!onDevice && file.size > MAX_UPLOAD_BYTES) {
      setError("File too large. Maximum size is 4MB")
      setIsProcessing(false)
      return
    }

    if (onDevice) {
      try {
        if (file.type === "application/pdf") throw new Error("On-device mode reads PNG and JPEG images. Turn it off for PDFs.")
        const { analyzeOnDevice } = await import("@/lib/on-device")
        onUploadComplete(await analyzeOnDevice(file))
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to read the image on this device.")
      } finally {
        setIsProcessing(false)
      }
      return
    }

    const formData = new FormData()
    formData.append("file", file)

    if (ocrPassphrase) {
      formData.append("ocrEnabled", "true")
      formData.append("passphrase", ocrPassphrase)
    }

    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        body: formData,
      })

      const contentType = response.headers.get("content-type")

      if (!contentType?.includes("application/json")) {
        throw new Error("Server returned an invalid response. Please try again.")
      }

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || `Server error: ${response.status}`)
      }

      onUploadComplete(data)
    } catch (err) {
      setError((err instanceof Error && err.message) || "Failed to analyze report. Please try again.")
    } finally {
      setIsProcessing(false)
    }
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    setError(null)

    const file = e.dataTransfer.files[0]
    if (file && ACCEPTED_TYPES.includes(file.type)) {
      processFile(file)
    } else {
      setError("Invalid file type. Please upload a PDF, PNG or JPEG file.")
    }
  }

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    // Allow choosing the same file again after an error
    e.target.value = ""
    setError(null)
    if (file) {
      processFile(file)
    }
  }

  const handleSample = async () => {
    const { sampleResult } = await import("@/lib/sample-report")
    onUploadComplete(sampleResult())
  }

  const handleClick = () => {
    if (!isProcessing) {
      fileInputRef.current?.click()
    }
  }

  return (
    <div className="w-full">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.png,.jpg,.jpeg"
        onChange={handleFileInput}
        className="hidden"
        disabled={isProcessing}
      />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3, duration: 0.5 }}
        onClick={handleClick}
        onDragOver={(e) => {
          e.preventDefault()
          setIsDragging(true)
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`
          relative border-2 border-dashed rounded-2xl p-10 md:p-14 text-center transition-all duration-500 overflow-hidden
          ${isDragging ? "border-primary bg-primary/5 scale-[1.01]" : "border-border hover:border-primary/50"}
          ${isProcessing ? "pointer-events-none" : "cursor-pointer hover:bg-card/50"}
          ${error ? "border-danger/50" : ""}
          has-[button:focus-visible]:border-primary
          card-warm
        `}
      >
        <div className="absolute inset-0 dot-pattern opacity-20" />

        {/* Scanning line animation during processing */}
        <AnimatePresence>
          {isProcessing && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 overflow-hidden pointer-events-none"
            >
              <div className="scan-line" />
            </motion.div>
          )}
        </AnimatePresence>

        <div className="relative z-10 flex flex-col items-center gap-6">
          <AnimatePresence mode="wait" initial={false}>
            {isProcessing ? (
              <motion.div
                key="processing"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="flex flex-col items-center gap-8 py-4"
              >
                <div className="relative">
                  <motion.div
                    animate={{ scale: [1, 1.1, 1], opacity: [0.3, 0.6, 0.3] }}
                    transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }}
                    className="absolute inset-0 rounded-full bg-primary/20"
                    style={{ margin: "-12px" }}
                  />

                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ duration: 8, repeat: Infinity, ease: "linear" }}
                    className="w-24 h-24 rounded-full border-2 border-primary/30 relative"
                  >
                    {/* Orbiting dot */}
                    <motion.div
                      className="absolute w-3 h-3 bg-primary rounded-full shadow-lg"
                      style={{ top: "-6px", left: "50%", marginLeft: "-6px" }}
                    />
                  </motion.div>

                  <motion.div
                    animate={{ rotate: -360 }}
                    transition={{ duration: 5, repeat: Infinity, ease: "linear" }}
                    className="absolute inset-4 rounded-full border-2 border-accent/40"
                  >
                    <motion.div
                      className="absolute w-2 h-2 bg-accent rounded-full"
                      style={{ bottom: "-4px", left: "50%", marginLeft: "-4px" }}
                    />
                  </motion.div>

                  <motion.div
                    animate={{ scale: [1, 1.1, 1] }}
                    transition={{ duration: 2, repeat: Infinity }}
                    className="absolute inset-0 flex items-center justify-center"
                  >
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-primary to-accent flex items-center justify-center shadow-lg">
                      <Activity className="w-6 h-6 text-primary-foreground" />
                    </div>
                  </motion.div>
                </div>

                <div className="text-center space-y-1">
                  <p className="text-lg font-serif font-medium text-foreground mb-2">
                    Analyzing Report
                  </p>
                  <p className="text-sm text-muted-foreground font-mono bg-muted/50 px-4 py-1.5 rounded-lg border border-border">
                    {fileName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {onDevice ? "Reading the image on this device" : "This can take up to a minute"}
                  </p>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="idle"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="flex flex-col items-center gap-6"
              >
                <motion.div
                  animate={{ y: isDragging ? -10 : 0 }}
                  transition={{ duration: 0.3, type: "spring" }}
                  className="relative"
                >
                  <motion.div
                    animate={isDragging ? { scale: [1, 1.05, 1] } : {}}
                    transition={{ duration: 0.5, repeat: isDragging ? Infinity : 0 }}
                    className={`w-20 h-20 rounded-2xl flex items-center justify-center transition-all duration-300 ${isDragging
                      ? "bg-gradient-to-br from-primary to-accent shadow-xl glow-primary"
                      : "bg-gradient-to-br from-primary/10 to-accent/10 border border-primary/20"
                      }`}
                  >
                    {isDragging ? (
                      <Upload className="w-9 h-9 text-primary-foreground" />
                    ) : (
                      <FileText className="w-9 h-9 text-primary" />
                    )}
                  </motion.div>

                  {!isDragging && (
                    <>
                      <motion.div
                        animate={{ y: [-3, 3, -3], rotate: [0, 5, 0] }}
                        transition={{ duration: 4, repeat: Infinity }}
                        className="absolute -top-1 -right-2"
                      >
                        <div className="w-4 h-4 rounded-full bg-success/20 border border-success/30" />
                      </motion.div>
                      <motion.div
                        animate={{ y: [3, -3, 3], rotate: [0, -5, 0] }}
                        transition={{ duration: 3.5, repeat: Infinity }}
                        className="absolute -bottom-1 -left-2"
                      >
                        <div className="w-3 h-3 rounded-full bg-accent/30 border border-accent/40" />
                      </motion.div>
                    </>
                  )}
                </motion.div>

                <div className="text-center space-y-2">
                  <motion.h3
                    animate={{ scale: isDragging ? 1.02 : 1 }}
                    className="text-xl font-serif font-medium text-foreground"
                  >
                    {isDragging ? "Drop your file here" : "Upload Blood Report"}
                  </motion.h3>
                  <p className="text-muted-foreground text-sm">
                    Drag and drop or{" "}
                    {/* The keyboard way in: its click bubbles to the drop zone, which opens the file picker. */}
                    <button type="button" className="text-primary font-medium hover:underline rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
                      click to browse
                    </button>
                  </p>
                </div>

                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="px-3 py-1.5 rounded-lg bg-muted/50 border border-border font-medium">PDF</span>
                  <span className="px-3 py-1.5 rounded-lg bg-muted/50 border border-border font-medium">PNG</span>
                  <span className="px-3 py-1.5 rounded-lg bg-muted/50 border border-border font-medium">JPG</span>
                  <span className="text-border">|</span>
                  <span>Max 4MB</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                role="alert"
                className="px-4 py-3 rounded-xl bg-danger/10 border border-danger/30 text-danger text-sm"
              >
                {error}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm">
        <label className="flex items-center gap-2 text-muted-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={onDevice}
            disabled={isProcessing}
            onChange={(e) => setOnDevice(e.target.checked)}
            className="accent-primary"
          />
          On-device mode (images only, nothing uploaded)
        </label>
        <button
          type="button"
          onClick={handleSample}
          disabled={isProcessing}
          className="text-primary font-medium hover:underline disabled:opacity-50"
        >
          View a sample report
        </button>
      </div>
    </div>
  )
}
