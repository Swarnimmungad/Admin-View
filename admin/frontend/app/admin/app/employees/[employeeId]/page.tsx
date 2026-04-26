
'use client'

import React from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  Bot,
  Camera,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  FolderClosed,
  Lock,
  Power,
  Send,
  Shield,
  TerminalSquare,
  User,
} from 'lucide-react'
import { AppShell } from '@/components/app-shell'
import { EmployeeActionPanel } from '@/components/EmployeeActionPanel'
import { GlassCard } from '@/components/glass-card'
import { ReasonForAccessModal } from '@/components/reason-for-access-modal'
import { SeverityBadge } from '@/components/severity-badge'
import { ITSScoreChart } from '@/components/its-score-chart'
import { SessionStatusBadge } from '@/components/session-status-badge'
import { Button } from '@/components/ui/button'
import { adminApi } from '@/lib/api'

type RiskLevel = 'low' | 'medium' | 'high' | 'critical' | 'info'
type TimelineFilter = 'all' | 'high' | 'medium' | 'low'
type TimeFilter = '1h' | '24h' | 'all'

const metricCardClass = 'rounded-[10px] border border-white/10 bg-[#1e1e32] p-4'

const scoreValueClass = (score: number) => {
  if (score > 0.7) return 'text-[#ff4d4d]'
  if (score >= 0.4) return 'text-[#f59e0b]'
  return 'text-[#1a9e6e]'
}

const scoreBadgeClass = (score: number) => {
  if (score >= 0.7) return 'border-red-500/30 bg-red-500/20 text-red-400'
  if (score >= 0.3) return 'border-amber-500/30 bg-amber-500/20 text-amber-400'
  return 'border-green-500/30 bg-green-500/20 text-green-400'
}

const scoreBadgeLabel = (score: number) => {
  if (score >= 0.7) return 'BREACH'
  if (score >= 0.3) return 'ELEVATED'
  return 'SAFE'
}

const scoreRiskLevel = (score: number): RiskLevel => {
  if (score > 0.85) return 'critical'
  if (score > 0.7) return 'high'
  if (score >= 0.4) return 'medium'
  return 'low'
}

const normalizeRisk = (value?: string | null): RiskLevel => {
  const risk = String(value || 'low').toLowerCase()
  if (risk === 'critical') return 'critical'
  if (risk === 'high') return 'high'
  if (risk === 'medium' || risk === 'moderate') return 'medium'
  if (risk === 'info') return 'info'
  return 'low'
}

const riskDotClass: Record<RiskLevel, string> = {
  critical: 'bg-[#ff4d4d]',
  high: 'bg-[#ff4d4d]',
  medium: 'bg-[#f59e0b]',
  low: 'bg-[#1a9e6e]',
  info: 'bg-[#888888]',
}

const riskBadgeClass: Record<RiskLevel, string> = {
  critical: 'bg-[rgba(255,77,77,0.15)] text-[#ff4d4d]',
  high: 'bg-[rgba(255,77,77,0.15)] text-[#ff4d4d]',
  medium: 'bg-[rgba(245,158,11,0.15)] text-[#f59e0b]',
  low: 'bg-[rgba(26,158,110,0.15)] text-[#1a9e6e]',
  info: 'bg-[rgba(136,136,136,0.15)] text-[#aaaaaa]',
}

const riskBorderClass: Record<RiskLevel, string> = {
  critical: 'border-l-[#ff4d4d]',
  high: 'border-l-[#ff4d4d]',
  medium: 'border-l-[#f59e0b]',
  low: 'border-l-[#1a9e6e]',
  info: 'border-l-[#888888]',
}

const formatDateTime = (value?: string | number | Date | null) => {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString()
}

const formatTimeOnly = (value?: string | number | Date | null) => {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

const formatDurationSeconds = (value?: number | null) => {
  const total = Number(value || 0)
  if (!Number.isFinite(total) || total <= 0) return '0s'
  if (total >= 60) {
    const mins = Math.floor(total / 60)
    const secs = Math.round(total % 60)
    return `${mins}m ${secs}s`
  }
  return `${Math.round(total)}s`
}

const tryParseJson = (value: unknown) => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    return null
  }
}

const normalizeSessionSummary = (value: any) => {
  if (!value) return null

  const embedded = tryParseJson(value?.summaryText)
  const normalized = embedded && typeof embedded === 'object'
    ? { ...value, ...embedded }
    : value

  return {
    ...normalized,
    summaryText:
      typeof normalized?.summaryText === 'string'
        ? normalized.summaryText
        : 'No summary generated.',
    riskHighlights: Array.isArray(normalized?.riskHighlights)
      ? normalized.riskHighlights.filter(Boolean)
      : [],
    timelineEvents: Array.isArray(normalized?.timelineEvents)
      ? normalized.timelineEvents.filter(Boolean)
      : [],
    recommendedAction:
      typeof normalized?.recommendedAction === 'string'
        ? normalized.recommendedAction.replace(/_/g, ' ')
        : 'monitor',
    rateLimited: Boolean(normalized?.rateLimited),
    groqFailed: Boolean(normalized?.groqFailed),
    noSession: Boolean(normalized?.noSession),
    message: typeof normalized?.message === 'string' ? normalized.message : '',
  }
}

const buildBehaviorTimeline = (trackingData: any[]) => {
  const items: Array<{ ts: number; title: string; detail: string; risk: RiskLevel }> = []

  trackingData.forEach((item) => {
    const ts = new Date(item?.timestamp || Date.now()).getTime()
    const risk = normalizeRisk(item?.riskLevel || scoreRiskLevel(Number(item?.itsScore?.value || 0)))
    const windowTitle = item?.behavior?.activeWindowTitle
    if (windowTitle) {
      items.push({
        ts,
        title: 'App Switch',
        detail: String(windowTitle).slice(0, 80),
        risk,
      })
    }
  })

  return items
}

const buildTimelineEvents = ({
  trackingData,
  sessions,
  alerts,
  securityEvents,
}: {
  trackingData: any[]
  sessions: any[]
  alerts: any[]
  securityEvents: any[]
}) => {
  const events: Array<{ ts: number; title: string; detail: string; risk: RiskLevel }> = []

  events.push(...buildBehaviorTimeline(trackingData))

  sessions.forEach((session: any) => {
    events.push({
      ts: new Date(session?.startTime || session?.createdAt || Date.now()).getTime(),
      title: 'Session Started',
      detail: `Employee logged in from device ${session?.deviceId || session?.sessionId || 'unknown-device'}`,
      risk: 'low',
    })
  })

  alerts.forEach((alert: any) => {
    events.push({
      ts: new Date(alert?.detectedAt || alert?.createdAt || Date.now()).getTime(),
      title: alert?.title || 'Alert Triggered',
      detail: alert?.description || alert?.category || 'Security alert raised',
      risk: normalizeRisk(alert?.severity),
    })
  })

  securityEvents.forEach((event: any) => {
    const type = String(event?.event_type || 'security_event')
    const processName = event?.process?.name || event?.app_name || event?.payload?.processName || 'system'
    events.push({
      ts: new Date(event?.ts || event?.timestamp || Date.now()).getTime(),
      title: type.replace(/_/g, ' '),
      detail: processName,
      risk: normalizeRisk(event?.severity || event?.riskLevel),
    })
  })

  return events.sort((a, b) => b.ts - a.ts)
}

const groupTimelineEvents = (events: Array<{ ts: number; title: string; detail: string; risk: RiskLevel }>) =>
  events.reduce<Array<{ ts: number; title: string; detail: string; risk: RiskLevel; count: number }>>((acc, event) => {
    const last = acc[acc.length - 1]
    if (last && last.title === event.title && last.detail === event.detail && last.risk === event.risk) {
      last.count += 1
      return acc
    }
    acc.push({ ...event, count: 1 })
    return acc
  }, [])

export default function EmployeeDetailPage() {
  const params = useParams<{ employeeId: string }>()
  const router = useNavigate()
  const employeeId = decodeURIComponent(params?.employeeId || '')
  const hasEmployeeId = Boolean(employeeId && employeeId !== 'undefined' && employeeId !== 'null')

  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  const [employee, setEmployee] = React.useState<any | null>(null)
  const [trackingData, setTrackingData] = React.useState<any[]>([])
  const [sessions, setSessions] = React.useState<any[]>([])
  const [alerts, setAlerts] = React.useState<any[]>([])
  const [cases, setCases] = React.useState<any[]>([])
  const [screenshots, setScreenshots] = React.useState<any[]>([])
  const [securityEvents, setSecurityEvents] = React.useState<any[]>([])
  const [securitySummary, setSecuritySummary] = React.useState<any | null>(null)
  const [fileActivity, setFileActivity] = React.useState<any>({ current: [], timeline: [], alerts: [] })
  const [terminalActivity, setTerminalActivity] = React.useState<any>({ isCurrentlyOpen: false, commands: [], blocked: [] })
  const [clipboardActivity, setClipboardActivity] = React.useState<any>({ latest: null, history: [] })
  const [reportData, setReportData] = React.useState<any | null>(null)
  const [sessionSummary, setSessionSummary] = React.useState<any | null>(null)
  const [summaryLoading, setSummaryLoading] = React.useState(true)
  const [summaryError, setSummaryError] = React.useState('')
  const [summaryNoSession, setSummaryNoSession] = React.useState(false)
  const [summaryLastUpdated, setSummaryLastUpdated] = React.useState<Date | null>(null)
  const [summaryHistory, setSummaryHistory] = React.useState<any[]>([])
  const [summaryHistoryOpen, setSummaryHistoryOpen] = React.useState(false)
  const [summaryHistoryLoading, setSummaryHistoryLoading] = React.useState(false)
  const [summaryHistoryError, setSummaryHistoryError] = React.useState('')
  const [modalOpen, setModalOpen] = React.useState(false)
  const [selectedEvidenceId, setSelectedEvidenceId] = React.useState('')
  const [evidenceById, setEvidenceById] = React.useState<Record<string, string>>({})
  const [folderOpen, setFolderOpen] = React.useState(false)
  const [timelineFilter, setTimelineFilter] = React.useState<TimelineFilter>('all')
  const [timeFilter, setTimeFilter] = React.useState<TimeFilter>('24h')
  const [historyOpen, setHistoryOpen] = React.useState(false)
  const [historyPage, setHistoryPage] = React.useState(1)
  const [alertMessage, setAlertMessage] = React.useState('')
  const [actionFeedback, setActionFeedback] = React.useState<
    { kind: 'success' | 'warning' | 'error' | 'loading'; message: string } | null
  >(null)
  const [actionLoading, setActionLoading] = React.useState<'lock' | 'shutdown' | 'alert' | null>(null)
  const [generatingReport, setGeneratingReport] = React.useState(false)
  const inFlightRef = React.useRef(false)
  const summaryInFlightRef = React.useRef(false)
  const feedbackTimeoutRef = React.useRef<number | null>(null)

  const showActionFeedback = React.useCallback((kind: 'success' | 'warning' | 'error' | 'loading', message: string) => {
    setActionFeedback({ kind, message })
    if (feedbackTimeoutRef.current) window.clearTimeout(feedbackTimeoutRef.current)
    if (kind !== 'loading') {
      feedbackTimeoutRef.current = window.setTimeout(() => setActionFeedback(null), 1000)
    }
  }, [])

  React.useEffect(
    () => () => {
      if (feedbackTimeoutRef.current) window.clearTimeout(feedbackTimeoutRef.current)
    },
    []
  )

  const loadEmployeeData = React.useCallback(
    async (background = false) => {
      if (!hasEmployeeId) {
        if (!background) {
          setLoading(false)
          setError('Invalid employee selection. Please open an employee card again.')
        }
        return
      }
      if (inFlightRef.current) return
      inFlightRef.current = true

      if (!background) {
        setLoading(true)
        setError('')
      }

      try {
        const [employeeRes, trackingRes, sessionsRes, alertsRes, screenshotsRes, casesRes, securityRes, reportRes] =
          await Promise.allSettled([
            adminApi.employeeDetail(employeeId),
            adminApi.employeeTrackingData(employeeId, { limit: 100, timeRange: '7d' }),
            adminApi.employeeSessions(employeeId, { limit: 20, timeRange: '7d' }),
            adminApi.employeeAlerts(employeeId, { limit: 20 }),
            adminApi.employeeScreenshots(employeeId, { limit: 12 }),
            adminApi.cases({ userId: employeeId, limit: 20 }),
            adminApi.employeeSecurityEvents(employeeId, { limit: 100 }),
            adminApi.employeeReport(employeeId),
          ])

        if (employeeRes.status === 'fulfilled') setEmployee(employeeRes.value.employee || null)
        if (trackingRes.status === 'fulfilled') setTrackingData(trackingRes.value.data || [])
        if (sessionsRes.status === 'fulfilled') setSessions(sessionsRes.value.sessions || [])
        if (alertsRes.status === 'fulfilled') setAlerts(alertsRes.value.alerts || [])
        if (screenshotsRes.status === 'fulfilled') setScreenshots(screenshotsRes.value.screenshots || [])
        if (casesRes.status === 'fulfilled') setCases(casesRes.value.items || [])
        if (securityRes.status === 'fulfilled') {
          setSecurityEvents(securityRes.value.events || [])
          setSecuritySummary(securityRes.value.summary || null)
          setFileActivity(securityRes.value.fileActivity || { current: [], timeline: [], alerts: [] })
          setTerminalActivity(securityRes.value.terminalActivity || { isCurrentlyOpen: false, commands: [], blocked: [] })
          setClipboardActivity(securityRes.value.clipboardActivity || { latest: null, history: [] })
        }
        if (reportRes.status === 'fulfilled') setReportData(reportRes.value)
        const failedRequired = [
          employeeRes,
          trackingRes,
          sessionsRes,
          alertsRes,
          screenshotsRes,
          casesRes,
          securityRes,
        ].every((result) => result.status === 'rejected')

        if (failedRequired && !background) {
          setError('Failed to load employee details')
        }
      } catch (err) {
        if (!background) {
          setError(err instanceof Error ? err.message : 'Failed to load employee details')
        }
      } finally {
        inFlightRef.current = false
        if (!background) setLoading(false)
      }
    },
    [employeeId, hasEmployeeId]
  )

  React.useEffect(() => {
    void loadEmployeeData(false)
  }, [loadEmployeeData])

  React.useEffect(() => {
    if (!hasEmployeeId) return
    const pollMs = 30000
    const id = setInterval(() => {
      void loadEmployeeData(true)
    }, pollMs)
    return () => clearInterval(id)
  }, [hasEmployeeId, loadEmployeeData])

  const fetchSessionSummary = React.useCallback(
    async (silent = false) => {
      if (!hasEmployeeId || summaryInFlightRef.current) {
        return
      }

      if (!employee) {
        if (!loading) {
          setSummaryLoading(false)
        }
        return
      }

      if (employee && employee.isActive !== true) {
        setSessionSummary(null)
        setSummaryNoSession(true)
        setSummaryError('')
        setSummaryLastUpdated(null)
        setSummaryLoading(false)
        return
      }

      summaryInFlightRef.current = true
      if (!silent && !sessionSummary) {
        setSummaryLoading(true)
      }

      try {
        const summaryRes = await adminApi.sessionSummary(employeeId)
        const normalized = normalizeSessionSummary(summaryRes.data || summaryRes || null)

        if (normalized?.noSession) {
          setSessionSummary(null)
          setSummaryNoSession(true)
          setSummaryError('')
          setSummaryLastUpdated(null)
          return
        }

        setSessionSummary(normalized)
        setSummaryNoSession(false)
        setSummaryError('')
        setSummaryLastUpdated(new Date())
      } catch (err) {
        setSummaryNoSession(false)
        setSummaryError(err instanceof Error ? err.message : 'Failed to generate session summary')
      } finally {
        summaryInFlightRef.current = false
        setSummaryLoading(false)
      }
    },
    [employee, employeeId, hasEmployeeId, loading, sessionSummary]
  )

  React.useEffect(() => {
    void fetchSessionSummary(false)
  }, [fetchSessionSummary])

  React.useEffect(() => {
    setSummaryHistory([])
    setSummaryHistoryOpen(false)
    setSummaryHistoryError('')
  }, [employeeId])

  React.useEffect(() => {
    if (!hasEmployeeId) return
    const id = window.setInterval(() => {
      void fetchSessionSummary(true)
    }, 5 * 60 * 1000)
    return () => clearInterval(id)
  }, [fetchSessionSummary, hasEmployeeId])

  const fetchSummaryHistory = React.useCallback(
    async (force = false) => {
      if (!hasEmployeeId || (summaryHistoryLoading && !force)) {
        return
      }

      setSummaryHistoryLoading(true)
      setSummaryHistoryError('')
      try {
        const response = await adminApi.sessionSummaryHistory(employeeId, 6)
        const items = Array.isArray(response?.summaries)
          ? response.summaries.map((item) => normalizeSessionSummary(item)).filter(Boolean)
          : []
        setSummaryHistory(items)
      } catch (err) {
        setSummaryHistoryError(err instanceof Error ? err.message : 'Failed to load past session replays')
      } finally {
        setSummaryHistoryLoading(false)
      }
    },
    [employeeId, hasEmployeeId, summaryHistoryLoading]
  )

  React.useEffect(() => {
    if (!summaryHistoryOpen || summaryHistory.length > 0) return
    void fetchSummaryHistory(false)
  }, [fetchSummaryHistory, summaryHistory.length, summaryHistoryOpen])

  const chartData = React.useMemo(() => {
    const points = trackingData
      .slice()
      .sort((a, b) => new Date(a?.timestamp || 0).getTime() - new Date(b?.timestamp || 0).getTime())
      .map((item) => ({
        timestamp: item?.timestamp ? new Date(item.timestamp).toISOString() : '',
        itsScore: typeof item?.itsScore?.value === 'number' ? Number(item.itsScore.value.toFixed(3)) : null,
        phoneBoost: Number(item?.mlResults?.phoneBoost || item?.phoneBoost || 0),
        headPoseBoost: item?.mlResults?.headPoseBoost || item?.headPoseBoost || null,
      }))
      .filter((item) => item.timestamp && typeof item.itsScore === 'number') as Array<{ timestamp: string; itsScore: number; phoneBoost?: number; headPoseBoost?: any }>

    if (points.length > 0) return points

    const historyPoints = (employee?.recentItsHistory || [])
      .slice()
      .sort((a: any, b: any) => new Date(a?.timestamp || 0).getTime() - new Date(b?.timestamp || 0).getTime())
      .map((item: any) => ({
        timestamp: item?.timestamp ? new Date(item.timestamp).toISOString() : '',
        itsScore: typeof item?.itsScoreFinal === 'number' ? Number(item.itsScoreFinal.toFixed(3)) : null,
        phoneBoost: Number(item?.phoneBoost || 0),
        headPoseBoost: item?.headPoseBoost || null,
      }))
      .filter((item: any) => item.timestamp && typeof item.itsScore === 'number') as Array<{
        timestamp: string
        itsScore: number
        phoneBoost?: number
        headPoseBoost?: any
      }>

    if (historyPoints.length > 0) return historyPoints

    const fallbackScore = typeof employee?.itsScore?.current === 'number' ? Number(employee.itsScore.current.toFixed(3)) : null
    return fallbackScore !== null
      ? [{
          timestamp: new Date().toISOString(),
          itsScore: fallbackScore,
          phoneBoost: Number(employee?.latestItsSignal?.phoneBoost || 0),
          headPoseBoost: employee?.latestItsSignal?.headPoseBoost || null,
        }]
      : []
  }, [employee?.itsScore?.current, employee?.recentItsHistory, trackingData])

  const latestScore =
    typeof chartData[chartData.length - 1]?.itsScore === 'number'
      ? chartData[chartData.length - 1].itsScore
      : Number(employee?.itsScore?.current || 0)

  const latestTracking = React.useMemo(
    () =>
      trackingData
        .slice()
        .sort((a, b) => new Date(b?.timestamp || 0).getTime() - new Date(a?.timestamp || 0).getTime())[0] || null,
    [trackingData]
  )

  const latestItsSignal = employee?.latestItsSignal || null
  const zeroDayResult = latestItsSignal?.zeroDayResult || null
  const dnaResult = latestItsSignal?.dnaResult || null
  const browserExfilData = latestItsSignal?.browserExfilData || null
  const headPoseData = latestItsSignal?.headPoseData || null
  const headPoseBoost = latestItsSignal?.headPoseBoost || { total: 0, layer1: 0, layer2: 0, layer3: 0, rawCombined: 0, ceilingApplied: false }


  const incidentCount = alerts.length + cases.length
  const activeSession = React.useMemo(
    () =>
      sessions
        .filter((session) => session?.status === 'active')
        .sort(
          (a, b) =>
            new Date(b?.startTime || b?.createdAt || 0).getTime() -
            new Date(a?.startTime || a?.createdAt || 0).getTime()
        )[0] || null,
    [sessions]
  )
  const activeSessionId = employee?.activeSessionId || activeSession?.sessionId || null
  const analysisSessionActive = Boolean(employee?.isActive && activeSessionId)
  const cameraAvailable = Boolean(
    analysisSessionActive &&
      (employee?.cameraAvailable ||
        employee?.cameraStatus?.isAvailable ||
        employee?.monitoringScopes?.webcamEnabled ||
        activeSession?.cameraAvailability?.camera_available)
  )

  const moodSignal = React.useMemo(() => {
    return (
      employee?.latestMoodSignal ||
      employee?.recentWorkflowEvents?.find((event: any) => event?.moodSignal)?.moodSignal ||
      null
    )
  }, [employee?.latestMoodSignal, employee?.recentWorkflowEvents])

  const workflowCards = React.useMemo(() => {
    if (!analysisSessionActive) return []
    const screenshotCards = screenshots
      .filter((shot) => shot?.safeSignals?.screenIntelligence && (!activeSessionId || shot?.sessionId === activeSessionId))
      .map((shot) => ({
        id: shot.artifactId,
        at: shot.capturedAt || shot.createdAt,
        workflow: shot.safeSignals.screenIntelligence.category || 'screen_analysis',
        detail: shot.safeSignals.screenIntelligence.summary || 'Screen analysis completed with no major risk indicators.',
        confidence: shot.safeSignals.screenIntelligence.confidence || null,
        risk: normalizeRisk(shot.riskLevel || (shot.safeSignals.screenIntelligence.confidence > 0.8 ? 'medium' : 'low')),
      }))
    const workflowEventCards = (employee?.recentWorkflowEvents || [])
      .filter((event: any) => !activeSessionId || event?.sessionId === activeSessionId)
      .map((event: any, index: number) => ({
      id: event?.id || `workflow-${index}`,
      at: event?.timestamp || null,
      workflow: event?.detectedWorkflow || 'screen_analysis',
      detail:
        event?.frameDescription ||
        (Array.isArray(event?.riskIndicators) && event.riskIndicators.length > 0
          ? event.riskIndicators.join(', ')
          : 'Screen activity analyzed successfully.'),
      confidence: typeof event?.confidenceScore === 'number' ? event.confidenceScore : null,
      risk: normalizeRisk(
        Array.isArray(event?.riskIndicators) && event.riskIndicators.length > 0
          ? 'medium'
          : 'low'
      ),
    }))
    const combined = [...screenshotCards, ...workflowEventCards]
      .filter((card) => Boolean(card.workflow))
      .sort((a, b) => new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime())

    return combined.slice(0, 6)
  }, [activeSessionId, analysisSessionActive, employee?.recentWorkflowEvents, screenshots])

  const screenShareAvailable = React.useMemo(() => {
    return Boolean(
      analysisSessionActive &&
        (employee?.screenStatus?.isAvailable ||
          employee?.monitoringScopes?.screenshotsEnabled ||
          workflowCards.length > 0 ||
          screenshots.some((shot) => !activeSessionId || shot?.sessionId === activeSessionId))
    )
  }, [
    activeSessionId,
    analysisSessionActive,
    employee?.monitoringScopes?.screenshotsEnabled,
    employee?.screenStatus?.isAvailable,
    screenshots,
    workflowCards.length,
  ])

  const latestWorkflowPath = React.useMemo(() => {
    const path = workflowCards.map((card) => card.workflow).filter(Boolean)
    if (!path.length) return 'Waiting for processed screen or file activity from the current employee session.'
    return path.reverse().join(' -> ')
  }, [workflowCards])

  const timelineEvents = React.useMemo(
    () => buildTimelineEvents({ trackingData, sessions, alerts, securityEvents }),
    [alerts, securityEvents, sessions, trackingData]
  )

  const filteredTimeline = React.useMemo(() => {
    const now = Date.now()
    return timelineEvents.filter((event) => {
      const riskMatches =
        timelineFilter === 'all'
          ? true
          : timelineFilter === 'high'
            ? event.risk === 'high' || event.risk === 'critical'
            : event.risk === timelineFilter

      const timeMatches =
        timeFilter === 'all'
          ? true
          : timeFilter === '1h'
            ? event.ts >= now - 60 * 60 * 1000
            : event.ts >= now - 24 * 60 * 60 * 1000

      return riskMatches && timeMatches
    })
  }, [timeFilter, timelineEvents, timelineFilter])

  const groupedTimeline = React.useMemo(() => groupTimelineEvents(filteredTimeline), [filteredTimeline])

  const pageSize = 20
  const historyRows = React.useMemo(() => {
    const rows = trackingData
      .slice()
      .sort((a, b) => new Date(b?.timestamp || 0).getTime() - new Date(a?.timestamp || 0).getTime())
    const start = (historyPage - 1) * pageSize
    return rows.slice(start, start + pageSize)
  }, [historyPage, trackingData])
  const totalHistoryPages = Math.max(1, Math.ceil(trackingData.length / pageSize))

  React.useEffect(() => {
    setHistoryPage(1)
  }, [trackingData.length])

  const handleRequestEvidence = async (reasonText: string) => {
    if (!selectedEvidenceId) return
    const res = await adminApi.requestEvidenceAccess(selectedEvidenceId, {
      reasonCode: 'INVESTIGATION',
      reasonText,
    })
    const mimeType = res?.artifact?.mimeType || 'image/webp'
    const data = res?.data || ''
    if (data) {
      setEvidenceById((prev) => ({
        ...prev,
        [selectedEvidenceId]: `data:${mimeType};base64,${data}`,
      }))
    }
  }

  const getSuccessMessage = (action: 'lock' | 'shutdown' | 'alert') => {
    const messages = {
      lock: '✅ Lock command sent to employee workstation',
      shutdown: '✅ Shutdown scheduled — employee has 30 seconds to save work',
      alert: '✅ Alert sent — employee will see it on their screen',
    }
    return messages[action]
  }

  const handleAction = async (action: 'lock' | 'shutdown' | 'alert', extraData: Record<string, unknown> = {}) => {
    if (action === 'alert' && !String(extraData.message || '').trim()) {
      showActionFeedback('error', '❌ Alert message is required')
      return
    }

    try {
      setActionLoading(action)
      showActionFeedback('loading', 'Sending...')

      const payload =
        action === 'lock'
          ? { reason: 'Admin initiated lock screen request', confirm: true, ...extraData }
          : action === 'shutdown'
            ? { reason: 'Admin initiated shutdown from employee profile', confirm: true, delay: 30, ...extraData }
            : extraData
      const res = await adminApi.adminAction(action, employeeId, payload)

      if (res.success) {
        const resultPayload = res.result as Record<string, unknown> | undefined
        const isDryRun = Boolean(resultPayload?.dryRun)
        showActionFeedback(
          isDryRun ? 'warning' : 'success',
          isDryRun
            ? `⚠️ ${res.message || 'Action acknowledged in development mode only'}`
            : res.message || getSuccessMessage(action)
        )
        if (action === 'alert') setAlertMessage('')
        return
      }

      if (res.agentOffline) {
        showActionFeedback('warning', '⚠️ Desktop agent is offline for this employee')
        return
      }

      showActionFeedback('error', `❌ ${res.error || 'Action failed'}`)
    } catch (err: any) {
      if (err?.status === 503) {
        showActionFeedback(
          'warning',
          `⚠️ ${err?.message || 'Desktop agent is offline. Employee must have the agent running.'}`
        )
      } else {
        showActionFeedback(
          'error',
          `❌ ${err instanceof Error ? err.message : 'Could not reach admin server'}`
        )
      }
    } finally {
      setActionLoading(null)
    }
  }

  const handleGenerateReport = async () => {
    const targetSessionId = activeSessionId || sessions?.[0]?.sessionId
    if (!targetSessionId) {
      showActionFeedback('warning', 'No session available for report generation yet.')
      return
    }
    setGeneratingReport(true)
    showActionFeedback('loading', 'Generating forensic report...')
    try {
      const response = await adminApi.generateForensicReport({
        employeeId,
        sessionId: targetSessionId,
        options: {
          includeITSChart: true,
          includeCollusionData: true,
          includeScreenLabels: true,
          classification: 'CONFIDENTIAL',
        },
      })
      if (!response.ok) {
        const errorPayload = await response.json().catch(() => null)
        throw new Error(
          errorPayload?.message ||
            errorPayload?.error ||
            `Report generation failed (${response.status})`
        )
      }
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `AdminView_Report_${employeeId}_${new Date().toISOString().slice(0, 10)}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
      showActionFeedback('success', 'Forensic report generated and downloaded.')
    } catch (error) {
      showActionFeedback('error', error instanceof Error ? error.message : 'Could not generate report')
    } finally {
      setGeneratingReport(false)
    }
  }

  const handleAlert = () => {
    const preset = alertMessage.trim()
    const message = preset || window.prompt('Enter alert message to send to employee:')?.trim() || ''
    if (!message) return
    if (!preset) setAlertMessage(message)
    void handleAction('alert', { message, severity: 'warning' })
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex items-center gap-3">
          <Button variant="outline" onClick={() => router(-1)} className="border-border/40 bg-transparent">
            Back
          </Button>
          <h1 className="text-3xl font-bold text-foreground">
            {employee?.employeeId || employeeId}
          </h1>
        </div>

        {error ? (
          <GlassCard className="border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">{error}</GlassCard>
        ) : null}

        {loading ? <GlassCard className="p-4 text-sm text-muted-foreground">Loading employee data...</GlassCard> : null}

        {actionFeedback ? (
          <GlassCard
            className={`p-4 text-sm ${
              actionFeedback.kind === 'success'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : actionFeedback.kind === 'warning'
                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                  : actionFeedback.kind === 'error'
                    ? 'border-red-500/30 bg-red-500/10 text-red-300'
                    : 'border-blue-500/30 bg-blue-500/10 text-blue-200'
            }`}
          >
            {actionFeedback.message}
          </GlassCard>
        ) : null}

        {!loading && !error && !employee ? (
          <GlassCard className="p-4 text-sm text-muted-foreground">
            No employee data found for <span className="font-semibold text-foreground">{employeeId || 'unknown'}</span>.
          </GlassCard>
        ) : null}

        {employee ? (
          <>
            <section className="rounded-xl border border-white/10 bg-[#12121f] p-6">
              <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex items-start gap-4">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#1e1e32] text-[#7fe0b6]">
                    <User className="h-7 w-7" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-semibold text-white">{employee.name || employee.employeeId}</h2>
                    <p className="text-sm text-[#9ca3af]">
                      {employee.employeeId} • {employee.department || 'Unassigned'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="rounded-lg border border-white/10 bg-[#1e1e32] px-4 py-3">
                    <SessionStatusBadge isActive={employee.isActive} lastSeen={employee.lastSeen || employee.lastActivity} />
                  </div>
                  <Button onClick={handleGenerateReport} disabled={generatingReport} className="bg-[#1a9e6e] hover:bg-[#16855d]">
                    {generatingReport ? 'Generating report...' : '🖨️ Generate Forensic Report'}
                  </Button>
                </div>
              </div>

              <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                <div className={metricCardClass}>
                  <p className="text-[0.75rem] uppercase tracking-[0.06em] text-[#888]">ITS Score</p>
                  <p className={`mt-2 text-[1.4rem] font-bold ${scoreValueClass(latestScore)}`}>{latestScore.toFixed(2)}</p>
                </div>
                <div className={metricCardClass}>
                  <p className="text-[0.75rem] uppercase tracking-[0.06em] text-[#888]">Sessions</p>
                  <p className="mt-2 text-[1.4rem] font-bold text-white">{employee?.statistics?.totalSessions ?? sessions.length}</p>
                </div>
                <div className={metricCardClass}>
                  <p className="text-[0.75rem] uppercase tracking-[0.06em] text-[#888]">Incidents</p>
                  <p className="mt-2 text-[1.4rem] font-bold text-white">{incidentCount}</p>
                </div>
                <div className={metricCardClass}>
                  <p className="text-[0.75rem] uppercase tracking-[0.06em] text-[#888]">Risk Level</p>
                  <div className="mt-2 inline-flex rounded-full border border-white/10 px-3 py-1">
                    <span className={`text-sm font-semibold uppercase ${scoreValueClass(latestScore)}`}>
                      {scoreRiskLevel(latestScore)}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-white/10 bg-[#12121f] p-6">
              <div className="mb-4 flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.18em] text-[#9ca3af]">
                <Shield className="h-4 w-4 text-[#1a9e6e]" />
                Admin Actions
              </div>
              <div className="grid gap-4 xl:grid-cols-[minmax(0,420px)_1fr]">
                <EmployeeActionPanel
                  employee={{
                    employeeId: employee.employeeId,
                    name: employee.name || employee.employeeId,
                  }}
                />
                <div className="rounded-xl border border-white/10 bg-[#1a1a26] p-4">
                  <p className="text-sm font-medium text-white">Action guidance</p>
                  <p className="mt-2 text-sm leading-6 text-[#9ca3af]">
                    Use the lock flow when you need an immediate screen freeze and unlock code.
                    Shutdown schedules a 30-second device power-off warning. Alert opens the
                    employee notification prompt and is audit-logged automatically.
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-white/10 bg-[#12121f] p-6">
              <div className="mb-4 flex items-center gap-2 text-lg font-semibold text-white">
                <span className="relative inline-flex h-7 w-7 items-center justify-center text-xl text-[#9ca3af]">
                  <Camera className="h-5 w-5" />
                  {!cameraAvailable && !moodSignal ? <span className="absolute text-[#ff4d4d]">/</span> : null}
                </span>
                Mood Analysis
              </div>
              {moodSignal ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#1e1e32] p-4">
                    <div>
                      <p className="text-xs uppercase tracking-[0.08em] text-[#888]">Latest Mood Signal</p>
                      <p className="mt-2 text-sm text-[#9ca3af]">
                        Captured {formatDateTime(moodSignal?.timestamp || moodSignal?.recordedAt || null)}
                      </p>
                    </div>
                    {!analysisSessionActive ? (
                      <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium text-white/55">
                        Session inactive — showing latest captured signal
                      </span>
                    ) : null}
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-lg border border-white/10 bg-[#1e1e32] p-5">
                      <p className="text-xs uppercase tracking-[0.08em] text-[#888]">Dominant Emotion</p>
                      <p className="mt-3 text-2xl font-semibold text-white">
                        {String(moodSignal?.dominantEmotion || 'neutral').replace(/^\w/, (s) => s.toUpperCase())}
                      </p>
                      <p className="mt-2 text-sm text-[#9ca3af]">
                        Confidence {Number(moodSignal?.confidence || 0).toFixed(2)}
                      </p>
                    </div>

                    <div className="rounded-lg border border-white/10 bg-[#1e1e32] p-5">
                      <p className="text-xs uppercase tracking-[0.08em] text-[#888]">Signal Status</p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.12em] ${
                            moodSignal?.anomalyFlag
                              ? 'border border-red-500/20 bg-red-500/10 text-red-300'
                              : 'border border-emerald-500/20 bg-emerald-500/10 text-emerald-300'
                          }`}
                        >
                          {moodSignal?.anomalyFlag ? 'Anomaly detected' : 'Normal'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-lg border border-white/10 bg-[#1e1e32] p-5">
                      <div className="mb-2 flex items-center justify-between text-sm text-[#9ca3af]">
                        <span>Stress</span>
                        <span>{Number(moodSignal?.stressIndicator || 0).toFixed(2)} / 1.0</span>
                      </div>
                      <div className="h-2 rounded bg-[#12121f]">
                        <div
                          className="h-2 rounded bg-[#ff4d4d]"
                          style={{ width: `${Math.min(100, Math.max(0, Number(moodSignal?.stressIndicator || 0) * 100))}%` }}
                        />
                      </div>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#1e1e32] p-5">
                      <div className="mb-2 flex items-center justify-between text-sm text-[#9ca3af]">
                        <span>Engagement</span>
                        <span>{Number(moodSignal?.engagementLevel || 0).toFixed(2)} / 1.0</span>
                      </div>
                      <div className="h-2 rounded bg-[#12121f]">
                        <div
                          className="h-2 rounded bg-[#1a9e6e]"
                          style={{ width: `${Math.min(100, Math.max(0, Number(moodSignal?.engagementLevel || 0) * 100))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ) : !analysisSessionActive ? (
                <div className="rounded-lg border border-dashed border-white/10 bg-[#1e1e32] p-5 text-sm text-[#9ca3af]">
                  Employee is not in an active session. Mood analysis will appear when they log in and enable the camera.
                </div>
              ) : !cameraAvailable ? (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '32px 16px',
                    background: 'rgba(255,255,255,0.02)',
                    borderRadius: 10,
                    border: '1px dashed rgba(255,255,255,0.08)',
                    textAlign: 'center',
                    gap: 10,
                  }}
                >
                  <div style={{ fontSize: '2rem' }}>📷</div>
                  <p
                    style={{
                      color: '#888',
                      fontSize: '0.9rem',
                      fontWeight: 600,
                      margin: 0,
                    }}
                  >
                    Camera Unavailable
                  </p>
                  <p
                    style={{
                      color: '#555',
                      fontSize: '0.8rem',
                      margin: 0,
                      maxWidth: 280,
                    }}
                  >
                    Mood analysis requires webcam consent and a live workstation camera signal. If the employee just
                    enabled the camera, the first mood signal may still be arriving.
                  </p>
                </div>
              ) : !moodSignal ? (
                <div className="rounded-lg border border-white/10 bg-[#1e1e32] p-5 text-sm text-[#9ca3af]">
                  <p className="text-base font-semibold text-white">Waiting for first mood signal...</p>
                  <p className="mt-2">Camera access is enabled. Analysis runs every 30 seconds and appears here after the first processed frame.</p>
                </div>
              ) : (
                <div className="rounded-lg border border-white/10 bg-[#1e1e32] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-base font-semibold text-white">
                      Dominant Emotion: {String(moodSignal.dominantEmotion || 'neutral').toUpperCase()}
                    </p>
                    <p className="text-sm text-[#9ca3af]">
                      Last updated: {formatTimeOnly(moodSignal.timestamp || moodSignal.recordedAt)}
                    </p>
                  </div>
                  <div className="mt-5 space-y-4">
                    <div>
                      <div className="mb-2 flex items-center justify-between text-sm text-[#9ca3af]">
                        <span>Stress Indicator</span>
                        <span>{Number(moodSignal.stressIndicator || 0).toFixed(1)} / 1.0</span>
                      </div>
                      <div className="h-2 rounded bg-[#12121f]">
                        <div
                          className="h-2 rounded bg-[#f59e0b]"
                          style={{ width: `${Math.min(100, Math.max(0, Number(moodSignal.stressIndicator || 0) * 100))}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="mb-2 flex items-center justify-between text-sm text-[#9ca3af]">
                        <span>Engagement</span>
                        <span>{Number(moodSignal.engagementLevel || 0).toFixed(1)} / 1.0</span>
                      </div>
                      <div className="h-2 rounded bg-[#12121f]">
                        <div
                          className="h-2 rounded bg-[#1a9e6e]"
                          style={{ width: `${Math.min(100, Math.max(0, Number(moodSignal.engagementLevel || 0) * 100))}%` }}
                        />
                      </div>
                    </div>
                    <p className={`text-sm ${moodSignal.anomalyFlag ? 'text-[#ff4d4d]' : 'text-[#7fe0b6]'}`}>
                      {moodSignal.anomalyFlag ? 'Potential mood anomaly detected' : 'No anomaly detected'}
                    </p>
                  </div>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-white/10 bg-[#12121f] p-6">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-lg font-semibold text-white">
                  <Bot className="h-5 w-5 text-[#1a9e6e]" />
                  AI Screen Analysis
                </div>
                <span className="rounded-full border border-[rgba(26,158,110,0.3)] bg-[rgba(26,158,110,0.1)] px-3 py-1 text-xs font-medium text-[#1a9e6e]">
                  Powered by Gemini Vision
                </span>
              </div>
              {!analysisSessionActive ? (
                <div className="rounded-lg border border-dashed border-white/10 bg-[#1e1e32] p-5 text-sm text-[#9ca3af]">
                  Employee is not in an active session. Screen analysis will appear when they log in and share their screen.
                </div>
              ) : !workflowCards.length ? (
                <div className="rounded-lg border border-dashed border-white/10 bg-[#1e1e32] p-5 text-sm text-[#9ca3af]">
                  <p>
                    {screenShareAvailable
                      ? 'Screen share is enabled. Waiting for the first processed AI screen analysis result.'
                      : 'Employee is active, but screen sharing consent is not enabled yet.'}
                  </p>
                  <p className="mt-2 text-xs text-[#6b7280]">
                    Screen analysis usually appears within 30 seconds of the employee enabling screen share.
                  </p>
                </div>
              ) : (
                <>
                  <div className="rounded-lg border border-white/10 bg-[#1e1e32] p-4 text-sm text-[#9ca3af]">
                    <p className="text-xs uppercase tracking-[0.08em] text-[#888]">Latest Activity Path</p>
                    <p className="mt-2 text-white">{latestWorkflowPath}</p>
                  </div>
                  <div className="mt-4 space-y-3">
                    {workflowCards.map((card) => (
                      <div
                        key={card.id}
                        className={`flex flex-col gap-2 rounded-lg border p-4 md:flex-row md:items-start md:justify-between ${
                          card.risk === 'high' || card.risk === 'critical'
                            ? 'border-[rgba(255,77,77,0.4)] bg-[#1a1a2e]'
                            : 'border-white/10 bg-[#1a1a2e]'
                        }`}
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-white">{formatTimeOnly(card.at)}</p>
                            <span
                              className={`rounded px-2 py-0.5 text-[0.75rem] ${
                                card.risk === 'high' || card.risk === 'critical'
                                  ? 'border border-[rgba(255,77,77,0.3)] bg-[rgba(255,77,77,0.1)] text-[#ff4d4d]'
                                  : 'border border-[rgba(26,158,110,0.3)] bg-[rgba(26,158,110,0.1)] text-[#1a9e6e]'
                              }`}
                            >
                              {card.workflow}
                            </span>
                          </div>
                          <p className="mt-2 text-sm text-[#cbd5e1]">{card.detail}</p>
                        </div>
                        <div className="text-sm text-[#9ca3af]">
                          Confidence {card.confidence !== null ? Number(card.confidence).toFixed(1) : '—'}
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-4 text-sm text-[#7fe0b6]">
                    Risk indicators found:{' '}
                    {sessionSummary?.riskHighlights?.length ? sessionSummary.riskHighlights.join(', ') : 'None in last 30 minutes'}
                  </p>
                </>
              )}
            </section>

            <section className="relative overflow-hidden rounded-[22px] border border-white/10 bg-[radial-gradient(circle_at_top_left,rgba(16,92,73,0.16),transparent_38%),linear-gradient(180deg,#131322_0%,#10101a_100%)] p-6 shadow-[0_18px_60px_rgba(0,0,0,0.28)]">
              <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(120deg,rgba(255,255,255,0.02),transparent_32%,transparent_68%,rgba(255,255,255,0.01))]" />
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div className="relative z-10">
                  <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.22em] text-emerald-200/85">
                    <FolderClosed className="h-3.5 w-3.5" />
                    File Intelligence
                  </div>
                  <h2 className="text-[1.65rem] font-semibold text-white">File Monitoring</h2>
                  <p className="mt-2 max-w-3xl text-sm leading-6 text-[#9ca3af]">
                    Desktop agent metadata for current files, recent file actions, and suspicious movement signals.
                  </p>
                </div>
                <div className="relative z-10 flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium text-white/55">
                    {fileActivity?.current?.length || 0} open
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium text-white/55">
                    {fileActivity?.timeline?.length || 0} events
                  </span>
                  <span className="rounded-full border border-amber-500/20 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-200/80">
                    {fileActivity?.alerts?.length || 0} flagged
                  </span>
                </div>
              </div>

              <div className="relative z-10 grid gap-4 xl:grid-cols-3">
                <div className="rounded-[18px] border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.04),rgba(255,255,255,0.02))] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-white/70">
                      Current File Activity
                    </h3>
                    <span className="text-xs text-white/35">{fileActivity?.current?.length || 0} open</span>
                  </div>
                  {fileActivity?.current?.length ? (
                    <div className="space-y-3">
                      {fileActivity.current.map((item: any, index: number) => (
                        <div
                          key={`${item.fileName}-${String(item.lastSeenAt)}-${index}`}
                          className="rounded-lg border border-white/8 bg-white/[0.03] px-3 py-3"
                        >
                          <p className="text-sm font-medium text-white">{item.fileName}</p>
                          <p className="mt-1 text-xs text-white/40">
                            {item.processName} · {item.directoryClass}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            {item.sensitive ? (
                              <span className="rounded-full border border-red-500/20 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold uppercase text-red-300">
                                Sensitive
                              </span>
                            ) : null}
                            {item.suspicious ? (
                              <span className="rounded-full border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold uppercase text-amber-300">
                                Watched
                              </span>
                            ) : null}
                            <span className="text-xs text-white/35">{formatTimeOnly(item.lastSeenAt)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-white/10 bg-[#12121f]/80 px-4 py-8 text-center">
                      <FolderClosed className="mx-auto h-8 w-8 text-white/20" />
                      <p className="mt-3 text-sm text-white/45">No active file handles detected right now.</p>
                    </div>
                  )}
                </div>

                <div className="rounded-[18px] border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.04),rgba(255,255,255,0.02))] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-white/70">
                      Recent File Timeline
                    </h3>
                    <span className="text-xs text-white/35">{fileActivity?.timeline?.length || 0} events</span>
                  </div>
                  {fileActivity?.timeline?.length ? (
                    <div className="space-y-2">
                      {fileActivity.timeline.map((item: any, index: number) => (
                        <div
                          key={`${item.fileName}-${item.operation}-${String(item.at)}-${index}`}
                          className="rounded-lg border border-white/8 bg-white/[0.03] px-3 py-3"
                        >
                          <p className="text-sm font-medium capitalize text-white">
                            {String(item.operation || 'opened').replace(/_/g, ' ')} {item.fileName}
                          </p>
                          <p className="mt-1 text-xs text-white/40">
                            {item.directoryClass} · {item.processName}
                          </p>
                          <p className="mt-2 text-xs text-white/35">{formatDateTime(item.at)}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-white/10 bg-[#12121f]/80 px-4 py-8 text-center">
                      <Shield className="mx-auto h-8 w-8 text-white/20" />
                      <p className="mt-3 text-sm text-white/45">The desktop agent has not reported file activity yet.</p>
                    </div>
                  )}
                </div>

                <div className="rounded-[18px] border border-amber-500/10 bg-[linear-gradient(180deg,rgba(245,158,11,0.05),rgba(255,255,255,0.02))] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-white/70">
                      Suspicious File Alerts
                    </h3>
                    <span className="text-xs text-white/35">{fileActivity?.alerts?.length || 0} flagged</span>
                  </div>
                  {fileActivity?.alerts?.length ? (
                    <div className="space-y-2">
                      {fileActivity.alerts.map((item: any, index: number) => (
                        <div
                          key={`${item.title}-${item.detail}-${String(item.at)}-${index}`}
                          className="rounded-lg border border-red-500/15 bg-red-500/5 px-3 py-3"
                        >
                          <p className="text-sm font-medium text-white">{item.title}</p>
                          <p className="mt-1 text-xs text-red-200/80">{item.detail}</p>
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-[0.12em] text-red-300/80">
                            {item.matchedKeyword ? <span>Keyword: {item.matchedKeyword}</span> : null}
                            <span>{formatTimeOnly(item.at)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-amber-500/10 bg-[#12121f]/80 px-4 py-8 text-center">
                      <AlertTriangle className="mx-auto h-8 w-8 text-amber-200/20" />
                      <p className="mt-3 text-sm text-white/45">No suspicious file movement alerts for this employee yet.</p>
                    </div>
                  )}
                </div>
              </div>
            </section>

            <section className="relative overflow-hidden rounded-[22px] border border-white/10 bg-[radial-gradient(circle_at_top_right,rgba(77,97,255,0.15),transparent_35%),linear-gradient(180deg,#131322_0%,#10101a_100%)] p-6 shadow-[0_18px_60px_rgba(0,0,0,0.28)]">
              <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,rgba(255,255,255,0.02),transparent_34%,transparent_70%,rgba(255,255,255,0.01))]" />
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div className="relative z-10">
                  <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-blue-400/20 bg-blue-400/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-200/85">
                    <TerminalSquare className="h-3.5 w-3.5" />
                    Command Intelligence
                  </div>
                  <h2 className="text-[1.65rem] font-semibold text-white">Terminal & Clipboard Intelligence</h2>
                  <p className="mt-2 max-w-3xl text-sm leading-6 text-[#9ca3af]">
                    Sanitized command telemetry and clipboard metadata from the employee workstation.
                  </p>
                </div>
                <div className="relative z-10 flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-3 py-1 text-xs font-medium ${
                    terminalActivity?.isCurrentlyOpen
                      ? 'border border-red-500/20 bg-red-500/10 text-red-200/85'
                      : 'border border-white/10 bg-white/[0.04] text-white/55'
                  }`}>
                    {terminalActivity?.isCurrentlyOpen ? 'terminal open' : 'terminal idle'}
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-medium text-white/55">
                    {terminalActivity?.commands?.length || 0} commands
                  </span>
                  <span className="rounded-full border border-red-500/20 bg-red-500/10 px-3 py-1 text-xs font-medium text-red-200/80">
                    {terminalActivity?.blocked?.length || 0} blocked
                  </span>
                  <span className="rounded-full border border-blue-400/20 bg-blue-400/10 px-3 py-1 text-xs font-medium text-blue-200/80">
                    {clipboardActivity?.history?.length || 0} clipboard events
                  </span>
                </div>
              </div>

              <div className="relative z-10 grid gap-4 xl:grid-cols-2">
                <div className="rounded-[18px] border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.04),rgba(255,255,255,0.02))] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-white/70">
                        Terminal Activity
                      </h3>
                      <p className="mt-1 text-xs text-white/35">
                        {terminalActivity?.isCurrentlyOpen
                          ? `Terminal activity seen ${formatTimeOnly(terminalActivity?.lastSeenAt)}`
                          : 'No active terminal foreground detected right now'}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] ${
                        terminalActivity?.isCurrentlyOpen
                          ? 'border border-red-500/20 bg-red-500/10 text-red-300'
                          : 'border border-white/10 bg-white/[0.03] text-white/45'
                      }`}
                    >
                      {terminalActivity?.isCurrentlyOpen ? 'Open' : 'Idle'}
                    </span>
                  </div>

                  {terminalActivity?.commands?.length ? (
                    <div className="space-y-3">
                      {terminalActivity.commands.map((item: any, index: number) => (
                        <div
                          key={`${item.commandPreview}-${String(item.at)}-${index}`}
                          className={`rounded-lg border px-3 py-3 ${
                            item.blocked
                              ? 'border-red-500/20 bg-red-500/5'
                              : item.commandRisk === 'critical' || item.commandRisk === 'high'
                                ? 'border-amber-500/20 bg-amber-500/5'
                                : 'border-white/8 bg-white/[0.03]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/60">
                                {item.processName || 'terminal'}
                              </span>
                              {item.blocked ? (
                                <span className="rounded-full border border-red-500/20 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-red-300">
                                  Blocked
                                </span>
                              ) : null}
                            </div>
                            <span className="text-xs text-white/35">{formatDateTime(item.at)}</span>
                          </div>
                          <p className="mt-3 font-mono text-sm leading-6 text-white/90">{item.commandPreview}</p>
                          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-[0.12em] text-white/45">
                            <span>{item.commandRisk || 'medium'} risk</span>
                            {item.matchedRules?.map((rule: string) => (
                              <span key={`${item.commandPreview}-${rule}`} className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-white/50">
                                {rule.replace(/_/g, ' ')}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-white/10 bg-[#12121f]/80 px-4 py-8 text-center">
                      <TerminalSquare className="mx-auto h-8 w-8 text-white/20" />
                      <p className="mt-3 text-sm text-white/45">
                        No command-line executions have been reported for this employee yet.
                      </p>
                    </div>
                  )}

                  {terminalActivity?.blocked?.length ? (
                    <div className="mt-4 rounded-lg border border-red-500/15 bg-red-500/5 px-3 py-3">
                      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-red-300">
                        Recent blocked commands
                      </p>
                      <div className="mt-3 space-y-2">
                        {terminalActivity.blocked.map((item: any, index: number) => (
                          <div key={`${item.commandPreview}-${index}`} className="text-sm text-red-100/85">
                            <p className="font-mono text-xs">{item.commandPreview}</p>
                            <p className="mt-1 text-[11px] uppercase tracking-[0.12em] text-red-300/70">
                              {item.matchedRules?.join(' • ') || 'policy rule'}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="rounded-[18px] border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.04),rgba(255,255,255,0.02))] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-white/70">
                        Clipboard Intelligence
                      </h3>
                      <p className="mt-1 text-xs text-white/35">
                        Privacy-safe clipboard metadata only. Raw copied text is never stored.
                      </p>
                    </div>
                    <span className="text-xs text-white/35">{clipboardActivity?.history?.length || 0} captured</span>
                  </div>

                  {clipboardActivity?.latest ? (
                    <div className="rounded-[18px] border border-blue-400/10 bg-[linear-gradient(180deg,rgba(59,130,246,0.06),rgba(255,255,255,0.02))] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/60">
                            {clipboardActivity.latest.classification || 'normal'}
                          </span>
                          <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-white/60">
                            {clipboardActivity.latest.eventType || 'paste'}
                          </span>
                        </div>
                        <span className="text-xs text-white/35">{formatDateTime(clipboardActivity.latest.at)}</span>
                      </div>
                      <p className="mt-3 text-sm text-white/85">
                        {clipboardActivity.latest.redacted_preview || 'Clipboard metadata captured without preview.'}
                      </p>
                      <div className="mt-3 grid gap-3 sm:grid-cols-3">
                        <div className="rounded-lg border border-white/8 bg-[#141421] px-3 py-3">
                          <p className="text-[11px] uppercase tracking-[0.12em] text-white/35">Length</p>
                          <p className="mt-2 font-mono text-sm text-white">{clipboardActivity.latest.length ?? 0} chars</p>
                        </div>
                        <div className="rounded-lg border border-white/8 bg-[#141421] px-3 py-3">
                          <p className="text-[11px] uppercase tracking-[0.12em] text-white/35">Entropy</p>
                          <p className="mt-2 font-mono text-sm text-white">
                            {Number(clipboardActivity.latest.entropy || 0).toFixed(2)}
                          </p>
                        </div>
                        <div className="rounded-lg border border-white/8 bg-[#141421] px-3 py-3">
                          <p className="text-[11px] uppercase tracking-[0.12em] text-white/35">Copy / Paste Count</p>
                          <p className="mt-2 font-mono text-sm text-white">{clipboardActivity.latest.copyPasteCount ?? 0}</p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-white/10 bg-[#12121f]/80 px-4 py-8 text-center">
                      <ClipboardList className="mx-auto h-8 w-8 text-white/20" />
                      <p className="mt-3 text-sm text-white/45">No clipboard metadata has been captured for this employee yet.</p>
                    </div>
                  )}

                  {clipboardActivity?.history?.length ? (
                    <div className="mt-4 space-y-2">
                      {clipboardActivity.history.map((item: any, index: number) => (
                        <div
                          key={`${item.hash || item.redacted_preview}-${String(item.at)}-${index}`}
                          className="rounded-lg border border-white/8 bg-white/[0.03] px-3 py-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm text-white/85">{item.redacted_preview || 'Clipboard event'}</p>
                            <span className="text-xs text-white/35">{formatTimeOnly(item.at)}</span>
                          </div>
                          <p className="mt-1 text-xs uppercase tracking-[0.12em] text-white/35">
                            {item.classification || 'normal'} • {item.eventType || 'paste'} • {item.length ?? 0} chars
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            </section>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              <GlassCard className="p-6 xl:col-span-2">
                <ITSScoreChart
                  data={chartData}
                  threshold={Number.parseFloat(import.meta.env.VITE_ITS_THRESHOLD || '0.7')}
                />
              </GlassCard>

              <GlassCard className="p-6">
                <h2 className="mb-4 text-lg font-semibold text-foreground">Recent Incidents</h2>
                <div className="space-y-3">
                  {cases.slice(0, 6).map((caseItem) => (
                    <div key={caseItem.caseId} className="rounded-lg border border-border/30 bg-card/40 p-3">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-semibold text-foreground">{caseItem.caseId}</p>
                        <SeverityBadge severity={(caseItem.severity || 'low') as any} />
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {caseItem.createdAt ? new Date(caseItem.createdAt).toLocaleString() : '-'}
                      </p>
                    </div>
                  ))}
                  {!cases.length ? <p className="text-sm text-muted-foreground">No incidents found.</p> : null}
                </div>
              </GlassCard>
            </div>

            <section className="rounded-xl border border-white/10 bg-[#12121f] p-6">
              <div className="mb-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <h2 className="text-lg font-semibold text-white">Activity Timeline</h2>
                <div className="flex flex-wrap gap-2">
                  {(['all', 'high', 'medium', 'low'] as TimelineFilter[]).map((filter) => (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => setTimelineFilter(filter)}
                      className={`rounded-full px-3 py-1 text-sm ${
                        timelineFilter === filter ? 'bg-[#2a2a4a] text-white' : 'bg-[#1a1a2e] text-[#888]'
                      }`}
                    >
                      {filter === 'all' ? 'All' : filter.charAt(0).toUpperCase() + filter.slice(1)}
                    </button>
                  ))}
                  {(['1h', '24h', 'all'] as TimeFilter[]).map((filter) => (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => setTimeFilter(filter)}
                      className={`rounded-full px-3 py-1 text-sm ${
                        timeFilter === filter ? 'bg-[#2a2a4a] text-white' : 'bg-[#1a1a2e] text-[#888]'
                      }`}
                    >
                      {filter === '1h' ? 'Last 1hr' : filter === '24h' ? 'Last 24hr' : 'All time'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                {groupedTimeline.map((event, idx) => (
                  <div key={`${event.ts}-${idx}`} className="flex gap-3">
                    <div className="mt-1 flex flex-col items-center">
                      <span className={`h-3 w-3 rounded-full ${riskDotClass[event.risk]}`} />
                      {idx < groupedTimeline.length - 1 ? <span className="mt-1 h-full w-px bg-white/10" /> : null}
                    </div>
                    <div className={`mb-2 ml-1 w-full rounded-r-lg border-l-4 bg-[#1a1a2e] p-4 ${riskBorderClass[event.risk]}`}>
                      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                        <div className="flex flex-wrap items-center gap-3">
                          <p className="text-sm font-semibold text-white">{formatTimeOnly(event.ts)}</p>
                          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold uppercase ${riskBadgeClass[event.risk]}`}>
                            {event.risk}
                          </span>
                          <p className="text-sm font-semibold text-white">
                            {event.title}
                            {event.count > 1 ? ` × ${event.count}` : ''}
                          </p>
                        </div>
                      </div>
                      <p className="mt-2 text-sm text-[#9ca3af]">{event.detail}</p>
                    </div>
                  </div>
                ))}
                {!groupedTimeline.length ? <p className="text-sm text-[#9ca3af]">Timeline will populate as new activity arrives.</p> : null}
              </div>
            </section>

            <section className="rounded-xl border border-white/10 bg-[#12121f] p-6">
              <h2 className="mb-4 text-lg font-semibold text-white">Full Tracking Parameters</h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                <div className={metricCardClass}>
                  <p className="text-[0.75rem] uppercase tracking-[0.06em] text-[#888]">ITS Score</p>
                  <p className={`mt-2 text-[1.6rem] font-bold ${scoreValueClass(Number(latestTracking?.itsScore?.value || latestScore || 0))}`}>
                    {Math.round(Number(latestTracking?.itsScore?.value || latestScore || 0) * 100)}%
                  </p>
                  <p className="mt-1 text-[0.75rem] text-[#666]">stable</p>
                </div>
                <div className={metricCardClass}>
                  <p className="text-[0.75rem] uppercase tracking-[0.06em] text-[#888]">Typing</p>
                  <p className="mt-2 text-[1.6rem] font-bold text-white">
                    {Math.round(Number(latestTracking?.keystrokeDynamics?.typingSpeed || 0))}
                  </p>
                  <p className="mt-1 text-[0.75rem] text-[#666]">keystrokes/min</p>
                </div>
                <div className={metricCardClass}>
                  <p className="text-[0.75rem] uppercase tracking-[0.06em] text-[#888]">Zero-Day Signal</p>
                  <p className={`mt-2 text-[1.6rem] font-bold ${Number(zeroDayResult?.anomalyScore || 0) >= 0.7 ? 'text-[#f87171]' : 'text-white'}`}>
                    {Math.round(Number(zeroDayResult?.anomalyScore || 0) * 100)}%
                  </p>
                  <p className="mt-1 text-[0.75rem] text-[#666]">
                    {zeroDayResult?.modelReady ? (zeroDayResult?.isAnomaly ? `ANOMALY ? +${Number(latestItsSignal?.zeroDayBoost || 0).toFixed(2)}` : 'NORMAL') : 'Model training'}
                  </p>
                </div>
                <div className={metricCardClass}>
                  <p className="text-[0.75rem] uppercase tracking-[0.06em] text-[#888]">DNA Match</p>
                  <p className={`mt-2 text-[1.6rem] font-bold ${dnaResult?.profileReady && !dnaResult?.isMatch ? 'text-[#f87171]' : 'text-white'}`}>
                    {Math.round(Number(dnaResult?.similarityScore || 1) * 100)}%
                  </p>
                  <p className="mt-1 text-[0.75rem] text-[#666]">
                    {dnaResult?.profileReady ? (dnaResult?.isMatch ? `Match ? +${Number(latestItsSignal?.dnaBoost || 0).toFixed(2)}` : `Mismatch ? +${Number(latestItsSignal?.dnaBoost || 0).toFixed(2)}`) : 'Building profile'}
                  </p>
                </div>
                <div className={metricCardClass}>
                  <p className="text-[0.75rem] uppercase tracking-[0.06em] text-[#888]">Mouse</p>
                  <p className="mt-2 text-[1.6rem] font-bold text-white">
                    {Math.round(Number(latestTracking?.mouseMovement?.speed || 0))}
                  </p>
                  <p className="mt-1 text-[0.75rem] text-[#666]">px/sec</p>
                </div>
                <div className={metricCardClass}>
                  <p className="text-[0.75rem] uppercase tracking-[0.06em] text-[#888]">Copy/Paste</p>
                  <p className="mt-2 text-[1.6rem] font-bold text-white">
                    {Math.round(Number(latestTracking?.systemUsage?.copyPasteActivity || 0))}
                  </p>
                  <p className="mt-1 text-[0.75rem] text-[#666]">events</p>
                </div>
                <div className={metricCardClass}>
                  <p className="text-[0.75rem] uppercase tracking-[0.06em] text-[#888]">Posture Signal</p>
                  <p className={`mt-2 text-[1.6rem] font-bold ${String(headPoseData?.postureLabel || 'NEUTRAL') === 'HEAD_DOWN' ? 'text-[#facc15]' : 'text-white'}`}>
                    {String(headPoseData?.postureLabel || 'NEUTRAL').replace('_', ' ')}
                  </p>
                  <div className="mt-2 space-y-1 text-[0.75rem] text-[#666]">
                    <p>Posture: {String(headPoseData?.postureLabel || 'NEUTRAL').replace('_', ' ')}</p>
                    <p>Eyes Looking Down: {headPoseData?.eyesLookingDown ? 'Yes' : 'No'}</p>
                    <p>Sustained Duration: {Number(headPoseData?.sustainedHeadDownSeconds || 0).toFixed(1)}s</p>
                    {Number(headPoseBoost?.layer1 || 0) > 0 ? <p>Base Posture · +{Number(headPoseBoost.layer1 || 0).toFixed(2)}</p> : null}
                    {Number(headPoseBoost?.layer2 || 0) > 0 ? <p>Typing Speed · +{Number(headPoseBoost.layer2 || 0).toFixed(2)}</p> : null}
                    {Number(headPoseBoost?.layer3 || 0) > 0 ? <p>Time Escalation · +{Number(headPoseBoost.layer3 || 0).toFixed(2)}</p> : null}
                    <p className="text-white/80">Total · +{Number(headPoseBoost?.total || 0).toFixed(2)}</p>
                    {headPoseBoost?.ceilingApplied ? (
                      <span className="inline-flex rounded-full border border-orange-500/30 bg-orange-500/10 px-2 py-0.5 text-[11px] font-semibold uppercase text-orange-300">
                        Ceiling Applied
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className={metricCardClass}>
                  <p className="text-[0.75rem] uppercase tracking-[0.06em] text-[#888]">Browser Exfiltration</p>
                  <p className={`mt-2 text-[1.6rem] font-bold ${String(browserExfilData?.exfilRisk || 'CLEAR') === 'HIGH' ? 'text-[#f87171]' : String(browserExfilData?.exfilRisk || 'CLEAR') === 'MEDIUM' ? 'text-[#fb923c]' : 'text-white'}`}>
                    {String(browserExfilData?.exfilRisk || 'CLEAR')}
                  </p>
                  <p className="mt-1 text-[0.75rem] text-[#666]">
                    {Number(browserExfilData?.uploadRateKbps || 0).toFixed(1)} KB/s ? +{Number(latestItsSignal?.browserExfilBoost || 0).toFixed(2)}
                  </p>
                </div>
                <div className={metricCardClass}>
                  <p className="text-[0.75rem] uppercase tracking-[0.06em] text-[#888]">Detected Domains</p>
                  <p className="mt-2 text-sm font-medium text-white">
                    {Array.isArray(browserExfilData?.detectedDomains) && browserExfilData.detectedDomains.length
                      ? browserExfilData.detectedDomains.slice(0, 2).join(', ')
                      : 'No suspicious cloud traffic'}
                  </p>
                  <p className="mt-1 text-[0.75rem] text-[#666]">Model ready: {zeroDayResult?.modelReady ? 'Yes' : 'No'}</p>
                </div>
                <div className={metricCardClass}>
                  <p className="text-[0.75rem] uppercase tracking-[0.06em] text-[#888]">External Devices</p>
                  <p
                    className={`mt-2 text-[1.6rem] font-bold ${
                      Number(latestTracking?.externalDeviceActivity?.usbConnections || 0) > 0 ||
                      Number(securitySummary?.usbEvents || 0) > 0
                        ? 'text-[#f59e0b]'
                        : 'text-white'
                    }`}
                  >
                    {Number(latestTracking?.externalDeviceActivity?.usbConnections || 0) > 0 ||
                    Number(securitySummary?.usbEvents || 0) > 0
                      ? 'INSERTED'
                      : 'CLEAR'}
                  </p>
                  <div className="mt-2 space-y-1 text-[0.75rem] text-[#666]">
                    <p>USB Connections: {Math.round(Number(latestTracking?.externalDeviceActivity?.usbConnections || 0))}</p>
                    <p>USB Event Alerts: {Math.round(Number(securitySummary?.usbEvents || 0))}</p>
                    <p>
                      Data Volume: {Number(latestTracking?.externalDeviceActivity?.usbDataVolume || 0).toFixed(1)} MB
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-6">
                <button
                  type="button"
                  onClick={() => setHistoryOpen((value) => !value)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1a1a2e] px-4 py-2 text-sm font-medium text-white"
                >
                  View Full History {historyOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
              </div>

              {historyOpen ? (
                <div className="mt-4 overflow-hidden rounded-xl border border-white/10 bg-[#12121f]">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-[#1a1a26] text-[11px] uppercase tracking-[0.08em] text-white/40">
                        <tr>
                          <th className="px-4 py-3 text-left">Time</th>
                          <th className="px-4 py-3 text-left">ITS</th>
                          <th className="px-4 py-3 text-left">Typing Speed</th>
                          <th className="px-4 py-3 text-left">Mouse Speed</th>
                          <th className="px-4 py-3 text-left">Copy/Paste</th>
                        </tr>
                      </thead>
                      <tbody>
                        {historyRows.map((item, index) => {
                          const itsScore = Number(item?.itsScore?.value || 0)
                          return (
                            <tr
                              key={item._id || `${item.timestamp}-${index}`}
                              className={`transition-colors hover:bg-white/[0.04] ${index % 2 === 0 ? 'bg-[#1a1a26]' : 'bg-white/[0.02]'}`}
                            >
                              <td className="border-t border-white/5 px-4 py-3 text-white">{formatDateTime(item.timestamp)}</td>
                              <td className="border-t border-white/5 px-4 py-3">
                                <span
                                  className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${scoreBadgeClass(
                                    itsScore
                                  )}`}
                                >
                                  {scoreBadgeLabel(itsScore)} {itsScore.toFixed(3)}
                                </span>
                              </td>
                              <td className="border-t border-white/5 px-4 py-3 text-white">
                                {Math.round(Number(item?.keystrokeDynamics?.typingSpeed || 0))}
                              </td>
                              <td className="border-t border-white/5 px-4 py-3 text-white">
                                {Math.round(Number(item?.mouseMovement?.speed || 0))}
                              </td>
                              <td className="border-t border-white/5 px-4 py-3 text-white">
                                {Math.round(Number(item?.systemUsage?.copyPasteActivity || 0))}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex items-center justify-between border-t border-white/5 px-4 py-3 text-sm text-[#9ca3af]">
                    <span>
                      Page {historyPage} of {totalHistoryPages}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        className="border-white/10 bg-transparent"
                        disabled={historyPage === 1}
                        onClick={() => setHistoryPage((page) => Math.max(1, page - 1))}
                      >
                        Previous
                      </Button>
                      <Button
                        variant="outline"
                        className="border-white/10 bg-transparent"
                        disabled={historyPage === totalHistoryPages}
                        onClick={() => setHistoryPage((page) => Math.min(totalHistoryPages, page + 1))}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}
            </section>

            <section className="rounded-xl border border-white/10 bg-[#12121f] p-6">
              {!folderOpen ? (
                <button type="button" onClick={() => setFolderOpen(true)} className="w-full cursor-pointer text-center">
                  <FolderClosed className="mx-auto h-14 w-14 text-[#1a9e6e]" />
                  <h2 className="mt-4 text-xl font-semibold text-white">Evidence Archive</h2>
                  <p className="mt-2 text-sm text-[#9ca3af]">{screenshots.length} items • Click to view evidence</p>
                  <span className="mt-5 inline-flex rounded-lg bg-gradient-to-r from-[#1a9e6e] to-[#0d7a54] px-5 py-2.5 text-sm font-semibold text-white">
                    Open Evidence Folder
                  </span>
                </button>
              ) : (
                <>
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold text-white">Evidence Archive</h2>
                      <p className="text-sm text-[#9ca3af]">{screenshots.length} items available for review</p>
                    </div>
                    <button type="button" onClick={() => setFolderOpen(false)} className="rounded-lg border border-white/10 bg-[#1a1a2e] px-3 py-2 text-sm text-white">
                      Close Folder ×
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3 xl:grid-cols-4">
                    {screenshots.map((shot) => {
                      const restricted = !evidenceById[shot.artifactId]
                      const safeSignals = shot.safeSignals
                      return (
                        <div key={shot.artifactId} className="rounded-lg border border-white/10 bg-[#1a1a2e] p-3">
                          {restricted ? (
                            <div className="flex h-32 flex-col items-center justify-center rounded-md bg-black/20 px-4 text-center">
                              <Lock className="mb-2 h-5 w-5 text-[#ff4d4d]" />
                              <p className="text-sm font-semibold text-white">Access Restricted</p>
                              <p className="mt-1 text-xs text-[#9ca3af]">
                                This evidence requires elevated access permissions.
                              </p>
                            </div>
                          ) : (
                            <img src={evidenceById[shot.artifactId]} alt={shot.artifactId} className="h-32 w-full rounded-md object-cover" />
                          )}
                          <div className="mt-3 flex items-center justify-between gap-2">
                            <SeverityBadge severity={(shot.riskLevel || 'low') as any} />
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 border-white/10 bg-transparent px-2 text-xs"
                              onClick={() => {
                                setSelectedEvidenceId(shot.artifactId)
                                setModalOpen(true)
                              }}
                            >
                              View
                            </Button>
                          </div>
                          {safeSignals ? (
                            <div className="mt-3 rounded-md border border-white/10 bg-[#12121f] p-3 text-[11px] text-[#9ca3af]">
                              <p className="text-xs font-semibold text-white">Safe Signals</p>
                              {(() => {
                                const phoneConfidence = Math.round(
                                  Number(
                                    safeSignals?.phoneSignal?.confidence ??
                                      safeSignals?.confidence?.phoneLikeObject ??
                                      0
                                  ) * 100
                                )
                                const phoneDetected =
                                  Boolean(safeSignals.phoneLikeObject) ||
                                  Boolean(safeSignals?.phoneSignal?.phoneDetected)
                                const detectionSource =
                                  safeSignals?.phoneSignal?.detectionSource ||
                                  safeSignals?.source ||
                                  'privacy-safe detector'
                                const candidateCount = Number(
                                  safeSignals?.phoneSignal?.candidateCount || 0
                                )
                                return (
                                  <div className="mt-2 space-y-2">
                                    <div className="flex items-center justify-between gap-3">
                                      <p>
                                        Phone-like object: {phoneDetected ? 'Yes' : 'No'}
                                      </p>
                                      <span
                                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] ${
                                          phoneDetected
                                            ? 'border border-amber-500/30 bg-amber-500/15 text-amber-300'
                                            : 'border border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                                        }`}
                                      >
                                        {phoneConfidence}% confidence
                                      </span>
                                    </div>
                                    <div className="h-1.5 overflow-hidden rounded-full bg-white/8">
                                      <div
                                        className={`h-full rounded-full transition-all ${
                                          phoneConfidence >= 70
                                            ? 'bg-gradient-to-r from-amber-400 to-red-400'
                                            : 'bg-gradient-to-r from-emerald-400 to-cyan-400'
                                        }`}
                                        style={{ width: `${Math.max(6, phoneConfidence)}%` }}
                                      />
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] uppercase tracking-[0.14em] text-white/35">
                                      <span>Source: {String(detectionSource).replace(/_/g, ' ')}</span>
                                      <span>Candidates: {candidateCount}</span>
                                    </div>
                                  </div>
                                )
                              })()}
                              <p>
                                Multiple persons:{' '}
                                {(safeSignals.multiplePersonsNearScreen || (safeSignals?.shoulderSurfing?.personCount || 0) > 1)
                                  ? 'Yes'
                                  : 'No'}
                              </p>
                              <p>Looking away: {Math.round(Number(safeSignals?.attentionProxy?.percentLookingAway || 0))}%</p>
                            </div>
                          ) : null}
                        </div>
                      )
                    })}
                    {!screenshots.length ? <p className="col-span-full text-sm text-[#9ca3af]">No evidence available.</p> : null}
                  </div>
                </>
              )}
            </section>

            <section className="rounded-xl border border-white/10 bg-[#12121f] p-6">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold text-white">Session Replay Summary</h2>
                {reportData?.summary?.riskTrend ? (
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold uppercase ${riskBadgeClass[normalizeRisk(reportData.summary.riskTrend)]}`}>
                    {reportData.summary.riskTrend}
                  </span>
                ) : null}
              </div>
              {summaryLoading && !sessionSummary ? (
                <div className="rounded-lg border border-white/10 bg-[#1e1e32] p-5 text-sm text-[#d1d5db]">
                  Gathering session data...
                </div>
              ) : summaryNoSession ? (
                <div className="rounded-lg border border-white/10 bg-[#1e1e32] p-5 text-sm text-[#9ca3af]">
                  No active session. Summary will appear when the employee logs in and starts a session.
                </div>
              ) : summaryError && !sessionSummary ? (
                <p className="text-sm text-[#f59e0b]">⚠️ {summaryError}</p>
              ) : sessionSummary ? (
                <div className="space-y-4">
                  {sessionSummary.rateLimited ? (
                    <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
                      Session replay summary is not available right now. Please try again after a few hours.
                    </div>
                  ) : null}
                  {!sessionSummary.rateLimited ? (
                    <div className="rounded-lg border border-white/10 bg-[#1e1e32] p-5">
                      <p className="text-sm leading-7 text-[#e5e7eb]">{sessionSummary.summaryText}</p>
                    </div>
                  ) : null}
                  {sessionSummary.riskHighlights?.length ? (
                    <div className="flex flex-wrap gap-2">
                      {sessionSummary.riskHighlights.map((item: string) => (
                        <span key={item} className="rounded-full border border-white/8 bg-[#1a1a2e] px-3 py-1 text-xs text-[#cbd5e1]">
                          {item}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {sessionSummary.timelineEvents?.length ? (
                    <div className="rounded-lg border border-white/10 bg-[#161625] p-4">
                      <div className="mb-3 flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-white">Key Timeline Events</h3>
                        <span className="text-xs text-white/35">
                          {sessionSummary.timelineEvents.length} captured
                        </span>
                      </div>
                      <div className="space-y-3">
                        {sessionSummary.timelineEvents.slice(0, 6).map((item: any, index: number) => {
                          const workflow = item?.workflow || item?.event || 'activity'
                          const detail = item?.indicators || item?.summary || item?.detail || 'Behavioral workflow observed.'
                          const when = item?.timestamp || item?.time || null
                          return (
                            <div
                              key={`${workflow}-${when || index}`}
                              className="rounded-xl border border-white/6 bg-white/[0.03] px-4 py-3"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <p className="text-sm font-medium text-white">
                                  {String(workflow).replace(/_/g, ' ')}
                                </p>
                                <span className="text-xs text-white/35">{formatDateTime(when)}</span>
                              </div>
                              <p className="mt-1 text-sm leading-6 text-[#aeb6c4]">
                                {String(detail).trim() || 'No additional indicators were returned for this event.'}
                              </p>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ) : null}
                  {!sessionSummary.rateLimited ? (
                    <p className="text-sm text-[#9ca3af]">
                      Recommended action:{' '}
                      <span className="font-semibold capitalize text-white">
                        {sessionSummary.recommendedAction || 'monitor'}
                      </span>
                    </p>
                  ) : null}
                  {summaryLastUpdated ? (
                    <p className="text-xs text-[#6b7280]">
                      Updated {summaryLastUpdated.toLocaleTimeString()}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="text-sm text-[#555]">No summary available for this session</p>
              )}
              <div className="mt-5 border-t border-white/10 pt-5">
                <button
                  type="button"
                  onClick={() => {
                    const next = !summaryHistoryOpen
                    setSummaryHistoryOpen(next)
                    if (next && summaryHistory.length === 0) {
                      void fetchSummaryHistory(false)
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-white transition hover:bg-white/10"
                >
                  {summaryHistoryOpen ? 'Hide Past Session Replays' : 'Show Past Session Replays'}
                  {summaryHistoryOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
                <p className="mt-2 text-xs text-[#6b7280]">
                  Each past session replay summarizes the full login-to-logout session using the stored tracking data for that session.
                </p>

                {summaryHistoryOpen ? (
                  <div className="mt-4 space-y-3">
                    {summaryHistoryLoading ? (
                      <div className="rounded-lg border border-white/10 bg-[#1e1e32] p-4 text-sm text-[#d1d5db]">
                        Loading past session replays...
                      </div>
                    ) : null}
                    {summaryHistoryError ? (
                      <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-4 text-sm text-amber-200">
                        {summaryHistoryError}
                      </div>
                    ) : null}
                    {!summaryHistoryLoading && !summaryHistoryError && summaryHistory.length === 0 ? (
                      <div className="rounded-lg border border-white/10 bg-[#1e1e32] p-4 text-sm text-[#9ca3af]">
                        No past session replays are stored yet.
                      </div>
                    ) : null}
                    {summaryHistory.map((item: any, index: number) => (
                      <div
                        key={`${item.sessionId || item.generatedAt || index}`}
                        className="group relative overflow-hidden rounded-2xl border border-white/10 bg-[linear-gradient(135deg,rgba(255,255,255,0.04),rgba(255,255,255,0.015))] p-5 shadow-[0_18px_45px_rgba(0,0,0,0.18)] transition-all duration-200 hover:-translate-y-0.5 hover:border-white/15 hover:shadow-[0_22px_55px_rgba(0,0,0,0.28)]"
                      >
                        <div className="pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-emerald-500/10 via-emerald-500/5 to-transparent opacity-80" />
                        <div className="relative flex flex-wrap items-start justify-between gap-4">
                          <div className="space-y-2">
                            <p className="text-base font-semibold tracking-[0.01em] text-white">
                              Session {item.sessionId || 'unknown'}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#94a3b8]">
                              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 uppercase tracking-[0.16em] text-white/45">
                                Replay Window
                              </span>
                              <span>{formatDateTime(item.sessionStartedAt)}</span>
                              <span className="text-white/20">→</span>
                              <span>{formatDateTime(item.sessionEndedAt)}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-300">
                                Stored Replay
                              </span>
                              {item.generatedAt ? (
                                <span className="text-[11px] uppercase tracking-[0.16em] text-white/35">
                                  Generated {formatDateTime(item.generatedAt)}
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <div className="flex items-start">
                            <span className={`rounded-full px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] shadow-inner ${riskBadgeClass[normalizeRisk(item.overallRisk || item.overallRiskAssessment || 'stable')]}`}>
                              {String(item.overallRisk || item.overallRiskAssessment || 'stable')}
                            </span>
                          </div>
                        </div>
                        <div className="relative mt-5 rounded-2xl border border-white/8 bg-[#11111b]/70 p-4">
                          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/35">
                            Session Summary
                          </p>
                          <p className="text-sm leading-7 text-[#d7deea]">
                            {item.summaryText}
                          </p>
                        </div>
                        {item.riskHighlights?.length ? (
                          <div className="relative mt-4">
                            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/35">
                              Key Highlights
                            </p>
                            <div className="flex flex-wrap gap-2.5">
                              {item.riskHighlights.map((highlight: string) => (
                                <span
                                  key={`${item.sessionId}-${highlight}`}
                                  className="rounded-full border border-white/8 bg-[#1a1a2e] px-3.5 py-1.5 text-xs text-[#cbd5e1] shadow-[0_0_0_1px_rgba(255,255,255,0.02)]"
                                >
                                  {highlight}
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </section>
          </>
        ) : null}

        <ReasonForAccessModal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          evidenceId={selectedEvidenceId}
          onSubmit={handleRequestEvidence}
        />
      </div>
    </AppShell>
  )
}

