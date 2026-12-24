"use client"

import { motion, AnimatePresence } from "framer-motion"
import {
  Activity, Droplets, Heart, Zap,
  AlertCircle, CheckCircle, AlertTriangle, Beaker, Flame, Shield,
  ChevronDown, ArrowRight, MessageCircle
} from "lucide-react"
import { useState, useMemo } from "react"
import type { AnalysisResult } from "@/lib/extraction"
import { healthStats, rangeGeometry, toViewTests, type Stats, type ViewTest as Test } from "@/lib/view-model"

interface ResultsPanelProps {
  data: AnalysisResult
  onAskAI: (context: string) => void
  onTestSelect: (test: Test | null) => void
  onTestHover: (test: Test | null) => void
  selectedTest: Test | null
  hoveredTest: Test | null
}

const categoryConfig: Record<string, { icon: any; color: string; bgColor: string }> = {
  "Complete Blood Count": {
    icon: Droplets,
    color: "text-primary",
    bgColor: "bg-primary/10"
  },
  "Metabolic Panel": {
    icon: Activity,
    color: "text-accent",
    bgColor: "bg-accent/10"
  },
  "Lipid Profile": {
    icon: Heart,
    color: "text-danger",
    bgColor: "bg-danger/10"
  },
  "Liver Function": {
    icon: Beaker,
    color: "text-warning",
    bgColor: "bg-warning/10"
  },
  "Kidney Function": {
    icon: Shield,
    color: "text-success",
    bgColor: "bg-success/10"
  },
  "Thyroid Function": {
    icon: Flame,
    color: "text-warning",
    bgColor: "bg-warning/10"
  },
  "Vitamins & Minerals": {
    icon: Zap,
    color: "text-accent",
    bgColor: "bg-accent/10"
  },
  "Other": {
    icon: Activity,
    color: "text-muted-foreground",
    bgColor: "bg-muted/50"
  },
}

const statusConfig = {
  normal: {
    icon: CheckCircle,
    color: "text-success",
    bgColor: "bg-success/10",
    borderColor: "border-success/20",
    label: "Normal",
  },
  borderline: {
    icon: AlertTriangle,
    color: "text-warning",
    bgColor: "bg-warning/10",
    borderColor: "border-warning/20",
    label: "Borderline",
  },
  abnormal: {
    icon: AlertCircle,
    color: "text-danger",
    bgColor: "bg-danger/10",
    borderColor: "border-danger/30",
    label: "Abnormal",
  },
}

function RangeVisualization({ test, animate = true }: { test: Test; animate?: boolean }) {
  const geometry = rangeGeometry(test)
  if (!geometry) {
    return <p className="mt-3 text-[11px] text-muted-foreground">{test.rangeText ? `Reference: ${test.rangeText}` : "No reference range printed"}</p>
  }
  const { status } = test

  const markerColor = status === "normal"
    ? "bg-success"
    : status === "borderline"
      ? "bg-warning"
      : "bg-danger"

  return (
    <div className="relative h-2.5 group mt-3">
      {/* Background track */}
      <div className="absolute inset-0 bg-muted/50 rounded-full overflow-hidden">
        {/* Normal range highlight */}
        <motion.div
          initial={animate ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.3 }}
          className="absolute h-full bg-success/20 rounded-full"
          style={{
            left: `${geometry.start}%`,
            width: `${geometry.width}%`
          }}
        />
      </div>

      {/* Value marker */}
      <motion.div
        initial={animate ? { left: "0%", opacity: 0, scale: 0.5 } : false}
        animate={{ left: `${geometry.marker}%`, opacity: 1, scale: 1 }}
        transition={{ duration: 0.8, ease: [0.34, 1.56, 0.64, 1], delay: 0.2 }}
        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2"
      >
        <div className={`w-4 h-4 rounded-full ${markerColor} shadow-lg ring-2 ring-background`} />
      </motion.div>
    </div>
  )
}

function HealthScoreRing({ score, label, size = 140 }: { score: number; label: Stats["label"]; size?: number }) {
  const radius = (size - 20) / 2
  const circumference = 2 * Math.PI * radius
  const strokeDashoffset = circumference - (score / 100) * circumference

  const getScoreColor = () => {
    if (label === "Excellent") return { stroke: "url(#scoreGradientGood)", text: "text-success" }
    if (label === "Good") return { stroke: "url(#scoreGradientOk)", text: "text-warning" }
    return { stroke: "url(#scoreGradientBad)", text: "text-danger" }
  }

  const colors = getScoreColor()

  return (
    <div className="relative health-ring" style={{ width: size, height: size }}>
      <svg className="w-full h-full transform -rotate-90">
        <defs>
          <linearGradient id="scoreGradientGood" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="oklch(0.65 0.14 145)" />
            <stop offset="100%" stopColor="oklch(0.70 0.16 145)" />
          </linearGradient>
          <linearGradient id="scoreGradientOk" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="oklch(0.70 0.15 70)" />
            <stop offset="100%" stopColor="oklch(0.75 0.16 70)" />
          </linearGradient>
          <linearGradient id="scoreGradientBad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="oklch(0.60 0.18 25)" />
            <stop offset="100%" stopColor="oklch(0.65 0.16 25)" />
          </linearGradient>
        </defs>
        {/* Background circle */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="currentColor"
          strokeWidth="10"
          fill="none"
          className="text-muted/30"
        />
        {/* Progress circle */}
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={colors.stroke}
          strokeWidth="10"
          fill="none"
          strokeLinecap="round"
          initial={{ strokeDasharray: circumference, strokeDashoffset: circumference }}
          animate={{ strokeDashoffset }}
          transition={{ duration: 1.5, ease: "easeOut", delay: 0.3 }}
          style={{ strokeDasharray: circumference }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <motion.span
          initial={{ opacity: 0, scale: 0.5 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.6, duration: 0.4, type: "spring" }}
          className={`text-4xl font-serif font-medium ${colors.text}`}
        >
          {score}
        </motion.span>
        <span className="text-[10px] text-muted-foreground uppercase tracking-wider mt-1">{label}</span>
      </div>
    </div>
  )
}

export default function ResultsPanel({
  data,
  onAskAI,
  onTestSelect,
  onTestHover,
  selectedTest,
  hoveredTest
}: ResultsPanelProps) {
  const [userExpanded, setUserExpanded] = useState<Set<string> | null>(null)

  const tests = useMemo(() => toViewTests(data.tests), [data])

  // Group by category
  const categorizedTests = useMemo(() => {
    return tests.reduce((acc: Record<string, Test[]>, test) => {
      if (!acc[test.category]) acc[test.category] = []
      acc[test.category].push(test)
      return acc
    }, {})
  }, [tests])

  const stats = useMemo(() => healthStats(tests), [tests])
  const criticalTests = tests.filter((t) => t.critical)

  // Categories open by default: the first one and any with abnormal results
  const defaultExpanded = useMemo(() => {
    const open = new Set<string>()
    Object.entries(categorizedTests).forEach(([category, categoryTests], idx) => {
      if (idx === 0 || categoryTests.some((t) => t.status === "abnormal")) open.add(category)
    })
    return open
  }, [categorizedTests])
  const expandedCategories = userExpanded ?? defaultExpanded

  const toggleCategory = (category: string) => {
    setUserExpanded((prev) => {
      const newSet = new Set(prev ?? defaultExpanded)
      if (newSet.has(category)) {
        newSet.delete(category)
      } else {
        newSet.add(category)
      }
      return newSet
    })
  }

  const handleTestClick = (test: Test) => {
    if (selectedTest?.id === test.id) {
      onTestSelect(null)
    } else {
      onTestSelect(test)
    }
  }

  return (
    <div className="max-w-4xl mx-auto pb-32 space-y-6">
      {/* Health Score Card */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="relative overflow-hidden rounded-2xl card-warm p-6"
      >
        <div className="flex flex-col sm:flex-row items-center gap-6">
          {/* Score Ring */}
          <HealthScoreRing score={stats.score} label={stats.label} />

          {/* Stats */}
          <div className="flex-1 w-full">
            <div className="mb-4">
              <h2 className="text-xl font-serif font-medium text-foreground mb-1">Your Results</h2>
              <p className="text-sm text-muted-foreground">
                {stats.total} biomarkers analyzed from your report
              </p>
            </div>

            {/* Mini stat cards */}
            <div className="grid grid-cols-3 gap-3">
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.4 }}
                className="p-3 rounded-xl bg-success/10 border border-success/20"
              >
                <div className="text-2xl font-mono font-bold text-success">{stats.normal}</div>
                <div className="text-[10px] text-success/80 uppercase tracking-wide font-medium">Normal</div>
              </motion.div>
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.5 }}
                className="p-3 rounded-xl bg-warning/10 border border-warning/20"
              >
                <div className="text-2xl font-mono font-bold text-warning">{stats.borderline}</div>
                <div className="text-[10px] text-warning/80 uppercase tracking-wide font-medium">Borderline</div>
              </motion.div>
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.6 }}
                className={`p-3 rounded-xl border ${stats.abnormal > 0
                  ? "bg-danger/10 border-danger/30"
                  : "bg-danger/5 border-danger/10"
                  }`}
              >
                <div className="text-2xl font-mono font-bold text-danger">{stats.abnormal}</div>
                <div className="text-[10px] text-danger/80 uppercase tracking-wide font-medium">Abnormal</div>
              </motion.div>
            </div>
          </div>
        </div>
      </motion.div>

      {data.sample && (
        <p role="status" className="p-3 rounded-xl bg-primary/10 border border-primary/20 text-sm text-foreground/80">
          Sample data from fictional lab reports, not a real patient.
        </p>
      )}

      {/* Critical values */}
      {criticalTests.length > 0 && (
        <div role="alert" className="p-4 rounded-xl bg-danger/15 border-2 border-danger/50">
          <h4 className="font-serif font-medium text-danger text-base mb-1">Contact a doctor now</h4>
          <p className="text-sm text-foreground/80 leading-relaxed">
            {criticalTests.map((t) => `${t.name} ${t.value} ${t.unit}`.trim()).join(", ")}{" "}
            {criticalTests.length > 1 ? "are" : "is"} in the range where labs phone the result through as urgent. Check
            the numbers against your original report and seek medical advice today.
          </p>
        </div>
      )}

      {/* Rows that failed validation */}
      {data.skipped > 0 && (
        <div role="status" className="p-4 rounded-xl bg-warning/10 border border-warning/30 text-sm text-foreground/80">
          {data.skipped} row{data.skipped > 1 ? "s" : ""} could not be read reliably and {data.skipped > 1 ? "are" : "is"} not
          shown{data.skipped_names.length > 0 ? `: ${data.skipped_names.join(", ")}` : ""}. Check{" "}
          {data.skipped > 1 ? "them" : "it"} on your original report.
        </div>
      )}

      {/* Attention Alert */}
      <AnimatePresence>
        {stats.abnormal > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.98 }}
            className="p-4 rounded-xl bg-danger/5 border border-danger/20 breathe-danger"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-danger/10 flex items-center justify-center flex-shrink-0">
                <AlertCircle className="w-5 h-5 text-danger" />
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="font-serif font-medium text-danger text-base mb-1">Attention Required</h4>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {stats.abnormal} test{stats.abnormal > 1 ? 's' : ''} outside normal range.
                  Click on any test card to see detailed insights.
                </p>
              </div>
              <button
                onClick={() => onAskAI("Explain all my abnormal results")}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-danger/10 hover:bg-danger/20 text-danger text-sm font-medium transition-all flex-shrink-0 border border-danger/20">
                <MessageCircle className="w-4 h-4" />
                Ask AI
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Categories */}
      <div className="space-y-4">
        {Object.entries(categorizedTests).map(([category, categoryTests], categoryIdx) => {
          const config = categoryConfig[category] || categoryConfig["Other"]
          const Icon = config.icon
          const isExpanded = expandedCategories.has(category)
          const categoryAbnormals = categoryTests.filter(t => t.status === "abnormal").length
          const categoryBorderlines = categoryTests.filter(t => t.status === "borderline").length

          return (
            <motion.div
              key={category}
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 + categoryIdx * 0.05 }}
            >
              {/* Category Header */}
              <button
                onClick={() => toggleCategory(category)}
                className={`
                  w-full flex items-center justify-between p-4 rounded-xl
                  card-warm transition-all duration-300 group
                  ${categoryAbnormals > 0 ? 'border-danger/30' : ''}
                `}
              >
                <div className="flex items-center gap-3">
                  <div className={`w-11 h-11 rounded-xl ${config.bgColor} flex items-center justify-center border border-border/50`}>
                    <Icon className={`w-5 h-5 ${config.color}`} />
                  </div>
                  <div className="text-left">
                    <h3 className="font-serif font-medium text-foreground">{category}</h3>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                      <span>{categoryTests.length} tests</span>
                      {categoryAbnormals > 0 && (
                        <span className="flex items-center gap-1 text-danger font-medium">
                          <span className="w-1.5 h-1.5 rounded-full bg-danger" />
                          {categoryAbnormals} abnormal
                        </span>
                      )}
                      {categoryBorderlines > 0 && categoryAbnormals === 0 && (
                        <span className="flex items-center gap-1 text-warning font-medium">
                          <span className="w-1.5 h-1.5 rounded-full bg-warning" />
                          {categoryBorderlines} borderline
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <motion.div
                  animate={{ rotate: isExpanded ? 180 : 0 }}
                  transition={{ duration: 0.2 }}
                  className="w-8 h-8 rounded-lg bg-muted/50 flex items-center justify-center group-hover:bg-muted transition-colors"
                >
                  <ChevronDown className="w-4 h-4 text-muted-foreground" />
                </motion.div>
              </button>

              {/* Test Cards */}
              <AnimatePresence>
                {isExpanded && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.25, ease: "easeInOut" }}
                    className="overflow-hidden"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
                      {categoryTests.map((test, testIdx) => {
                        const testConfig = statusConfig[test.status]
                        const StatusIcon = testConfig.icon
                        const isSelected = selectedTest?.id === test.id
                        const isHovered = hoveredTest?.id === test.id
                        const isHighlighted = isSelected || isHovered

                        return (
                          <motion.div
                            key={test.id}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: testIdx * 0.02 }}
                            onMouseEnter={() => onTestHover(test)}
                            onMouseLeave={() => onTestHover(null)}
                            onClick={() => handleTestClick(test)}
                            className={`
                              relative p-4 rounded-xl border cursor-pointer
                              transition-all duration-200 card-interactive
                              ${testConfig.borderColor} ${testConfig.bgColor}
                              ${isHighlighted
                                ? "ring-2 ring-primary/50 scale-[1.01] shadow-lg"
                                : "hover:shadow-md"
                              }
                              ${test.status === "abnormal" ? "breathe-danger" : ""}
                            `}
                          >
                            {/* Abnormal indicator dot */}
                            {test.status === "abnormal" && (
                              <motion.div
                                animate={{ scale: [1, 1.2, 1], opacity: [0.6, 1, 0.6] }}
                                transition={{ duration: 2, repeat: Infinity }}
                                className="absolute top-3 right-3 w-2.5 h-2.5 rounded-full bg-danger"
                              />
                            )}

                            {/* Content */}
                            <div className="flex items-start justify-between gap-3 mb-1">
                              <div className="flex-1 min-w-0">
                                <h4 className="font-medium text-sm text-foreground truncate">{test.name}</h4>
                                <div className="flex items-baseline gap-2 mt-1">
                                  <span className="text-2xl font-mono font-semibold text-foreground">{test.value}</span>
                                  <span className="text-xs text-muted-foreground">{test.unit}</span>
                                </div>
                              </div>
                              <div className={`w-8 h-8 rounded-lg ${testConfig.bgColor} flex items-center justify-center border ${testConfig.borderColor}`}>
                                <StatusIcon className={`w-4 h-4 ${testConfig.color}`} />
                              </div>
                            </div>

                            {/* Range Visualization */}
                            <RangeVisualization test={test} animate={true} />

                            {/* Hover hint */}
                            <motion.div
                              initial={{ opacity: 0, y: 5 }}
                              animate={{ opacity: isHighlighted ? 1 : 0, y: isHighlighted ? 0 : 5 }}
                              className="mt-3 flex items-center justify-between text-[10px]"
                            >
                              <span className={`${testConfig.color} font-medium`}>
                                {test.direction === "high" ? "High" : test.direction === "low" ? "Low" : testConfig.label}
                                {test.verified ? "" : " (as reported, not checked)"}
                              </span>
                              <span className="flex items-center gap-1 text-primary font-medium">
                                View details <ArrowRight className="w-3 h-3" />
                              </span>
                            </motion.div>
                          </motion.div>
                        )
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )
        })}
      </div>
    </div>
  )
}
