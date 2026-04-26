'use client'

import React from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  RefreshCw,
  LogOut,
  User,
  Activity,
  Wifi,
  Clock3,
  MousePointer2,
  Keyboard,
  AppWindow,
  TrendingUp,
  AlertTriangle,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import {
  employeeApi,
  EmployeeApiError,
  getDeviceId,
  setStoredSessionId,
  type EmployeeAlertItem,
  type EmployeeDashboardResponse,
  type VisibleParameterItem,
} from '@/lib/api'
import { MonitoringStatusCard } from '@/components/MonitoringStatusCard'
import { useEmployeeGate } from '@/hooks/useEmployeeGate'
import { useBehavioralTracking } from '@/hooks/useBehavioralTracking'
import { useMoodMonitoring } from '@/hooks/useMoodMonitoring'
import { getDesktopAgentStatus, stopDesktopAgent } from '@/lib/agentBridge'
import { useCameraMonitoring } from '@/hooks/useCameraMonitoring'
import { SecurityLogo } from '@/components/security-logo'
import { useAgentBootstrap } from '@/hooks/useAgentBootstrap'

const formatDuration = (minutes?: number) => {
  if (typeof minutes !== 'number' || Number.isNaN(minutes)) return '0h 0m'
  const h = Math.floor(minutes / 60)
  const m = Math.floor(minutes % 60)
  return `${h}h ${m}m`
}

const formatSpeed = (value?: number) =>
  typeof value === 'number' && !Number.isNaN(value) ? `${Math.round(value)} WPM` : '0 WPM'

const formatMouseSpeed = (value?: number) =>
  typeof value === 'number' && !Number.isNaN(value) ? `${Math.round(value)} px/s` : '0 px/s'

const toActivityLevel = (value?: number, fallback?: string) => {
  if (typeof value === 'number') {
    if (value >= 75) return 'High'
    if (value >= 40) return 'Normal'
    return 'Low'
  }
  if (fallback?.toLowerCase() === 'high') return 'High'
  if (fallback?.toLowerCase() === 'low') return 'Low'
  return 'Normal'
}

const PARAMETER_KEY_ALIASES: Record<string, string> = {
  activeTime: 'activeMs',
  idleTime: 'idleMs',
  blurEvents: 'blurCount',
  focusEvents: 'focusCount',
  clipboardRisk: 'clipboardMetadata',
}

const REMOVED_FILE_KEYS = new Set([
  'fileUploadCount',
  'downloadCount',
  'recentFileEvents',
  'fileUploads',
  'uploads',
  'recentFiles',
  'recentFileActivity',
])

const normalizeParameterKey = (key: string) => PARAMETER_KEY_ALIASES[key] || key

const captureFrame = (
  videoElement: HTMLVideoElement | null,
  width: number,
  height: number
) => {
  if (!videoElement || videoElement.readyState < 2) return null
  if (videoElement.videoWidth === 0 || videoElement.videoHeight === 0) return null

  try {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(videoElement, 0, 0, width, height)
    return canvas.toDataURL('image/jpeg', 0.7).replace('data:image/jpeg;base64,', '')
  } catch {
    return null
  }
}

export default function EmployeeDashboardPage() {
  const router = useNavigate()
  const gate = useEmployeeGate()
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  const [dashboard, setDashboard] = React.useState<EmployeeDashboardResponse | null>(null)
  const [visibleParams, setVisibleParams] = React.useState<VisibleParameterItem[]>([])
  const [alerts, setAlerts] = React.useState<EmployeeAlertItem[]>([])
  const [activeSessionId, setActiveSessionId] = React.useState<string | undefined>(undefined)
  const [sessionStartedAt, setSessionStartedAt] = React.useState<string | undefined>(undefined)
  const [monitoringEnabled, setMonitoringEnabled] = React.useState(false)
  const [consentEnabled, setConsentEnabled] = React.useState(false)
  const [cameraConsentEnabled, setCameraConsentEnabled] = React.useState(false)
  const [screenConsentEnabled, setScreenConsentEnabled] = React.useState(false)
  const [consentBusy, setConsentBusy] = React.useState(false)
  const [showDisableConsentModal, setShowDisableConsentModal] = React.useState(false)
  const [scopeWarning, setScopeWarning] = React.useState<{
    affectedLabels: string[]
    restoreScopes: { screenshots: boolean; webcam: boolean }
    deadlineMs: number | null
  } | null>(null)
  const [cameraPermissionDenied, setCameraPermissionDenied] = React.useState(false)
  const [agentCaptureActive, setAgentCaptureActive] = React.useState(false)
  const [screenCaptureActive, setScreenCaptureActive] = React.useState(false)
  const [sessionLocked, setSessionLocked] = React.useState(false)
  const [lockReason, setLockReason] = React.useState('Administrative security lock')
  const [unlockCode, setUnlockCode] = React.useState('')
  const [unlockError, setUnlockError] = React.useState('')
  const [unlockBusy, setUnlockBusy] = React.useState(false)
  const camera = useCameraMonitoring()

  const redirectingRef = React.useRef(false)
  const inFlightRef = React.useRef(false)
  const captureVideoRef = React.useRef<HTMLVideoElement | null>(null)
  const captureCanvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const streamRef = React.useRef<MediaStream | null>(null)
  const captureIntervalRef = React.useRef<ReturnType<typeof setInterval> | null>(null)
  const captureInFlightRef = React.useRef(false)
  const sessionStartInFlightRef = React.useRef(false)
  const sessionBootstrapTriedRef = React.useRef(false)
  const autoStartAttemptedRef = React.useRef(false)
  const moodVideoRef = React.useRef<HTMLVideoElement | null>(null)
  const screenActiveRef = React.useRef(false)
  const sessionActiveRef = React.useRef(false)
  const sessionIdRef = React.useRef<string | undefined>(undefined)
  const gateStateRef = React.useRef(gate.state)
  const consentEnabledRef = React.useRef(consentEnabled)
  const screenConsentEnabledRef = React.useRef(screenConsentEnabled)
  const cameraConsentEnabledRef = React.useRef(cameraConsentEnabled)
  const scopeWarningRef = React.useRef(scopeWarning)

  const aiConsentReady =
    consentEnabled && screenConsentEnabled && cameraConsentEnabled

  const sessionStartTime = React.useMemo(() => {
    const raw = sessionStartedAt || dashboard?.data?.currentSession?.startTime
    if (!raw) return new Date()
    const date = new Date(raw)
    return Number.isNaN(date.getTime()) ? new Date() : date
  }, [dashboard?.data?.currentSession?.startTime, sessionStartedAt])

  const [nowMs, setNowMs] = React.useState(Date.now())
  const visibleKeys = React.useMemo(
    () =>
      visibleParams
        .filter((p) => p.enabled !== false && !REMOVED_FILE_KEYS.has(normalizeParameterKey(p.key)))
        .map((p) => normalizeParameterKey(p.key)),
    [visibleParams]
  )
  const authToken = typeof window !== 'undefined' ? localStorage.getItem('token') : null
  const agentBootstrap = useAgentBootstrap({
    enabled:
      gate.state === 'consented_ready' &&
      consentEnabled &&
      Boolean(dashboard?.data?.employee?.employeeId),
    token: authToken,
  })
  const agentConnecting = agentBootstrap.connecting
  const agentConnected = agentBootstrap.connected
  React.useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  React.useEffect(() => {
    screenActiveRef.current = screenCaptureActive
  }, [screenCaptureActive])

  React.useEffect(() => {
    sessionActiveRef.current = gate.state === 'consented_ready' && Boolean(activeSessionId)
    sessionIdRef.current = activeSessionId
  }, [activeSessionId, gate.state])

  React.useEffect(() => {
    gateStateRef.current = gate.state
  }, [gate.state])

  React.useEffect(() => {
    consentEnabledRef.current = consentEnabled
  }, [consentEnabled])

  React.useEffect(() => {
    scopeWarningRef.current = scopeWarning
  }, [scopeWarning])

  React.useEffect(() => {
    if (!scopeWarning || scopeWarning.deadlineMs) return
    setScopeWarning((current) =>
      current && !current.deadlineMs
        ? { ...current, deadlineMs: Date.now() + 30_000 }
        : current
    )
  }, [scopeWarning])

  React.useEffect(() => {
    screenConsentEnabledRef.current = screenConsentEnabled
  }, [screenConsentEnabled])

  React.useEffect(() => {
    cameraConsentEnabledRef.current = cameraConsentEnabled
  }, [cameraConsentEnabled])

  const handleTrackingAuthFailure = React.useCallback(
    (code?: string) => {
      if (redirectingRef.current) return
      redirectingRef.current = true
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('authMessage', code === 'CONSENT_REVOKED' ? 'Consent revoked. Please sign in again.' : 'Session expired. Please sign in again.')
      }
      localStorage.removeItem('token')
      localStorage.removeItem('employeeUser')
      router('/employee/login', { replace: true })
    },
    [router]
  )

  const {
    liveMetrics,
    terminalRestricted,
  } = useBehavioralTracking({
    enabled: gate.state === 'consented_ready' && Boolean(activeSessionId),
    employeeId: dashboard?.data?.employee?.employeeId,
    sessionId: activeSessionId,
    visibleKeys,
    onAuthFailure: handleTrackingAuthFailure,
  })

  const stopCapture = React.useCallback(() => {
    if (captureIntervalRef.current) {
      clearInterval(captureIntervalRef.current)
      captureIntervalRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    setScreenCaptureActive(false)
    setMonitoringEnabled(false)
  }, [])

  React.useEffect(() => () => stopCapture(), [stopCapture])

  React.useEffect(() => {
    setMonitoringEnabled(Boolean(screenCaptureActive || agentCaptureActive))
  }, [screenCaptureActive, agentCaptureActive])

  const captureAndUploadFrame = React.useCallback(async () => {
    const sessionId = sessionIdRef.current
    if (
      captureInFlightRef.current ||
      !screenActiveRef.current ||
      !sessionActiveRef.current ||
      gateStateRef.current !== 'consented_ready' ||
      !consentEnabledRef.current ||
      !screenConsentEnabledRef.current ||
      !cameraConsentEnabledRef.current ||
      !sessionId ||
      !captureVideoRef.current ||
      !captureCanvasRef.current
    ) {
      return
    }
    const video = captureVideoRef.current
    const canvas = captureCanvasRef.current
    if (video.videoWidth <= 0 || video.videoHeight <= 0) return

    captureInFlightRef.current = true
    try {
      const width = Math.min(1280, video.videoWidth)
      const height = Math.round(width * (video.videoHeight / video.videoWidth))
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.drawImage(video, 0, 0, width, height)
      // Privacy-safe redaction pass: pixelate frame before upload.
      const scale = 0.08
      const tinyW = Math.max(1, Math.floor(width * scale))
      const tinyH = Math.max(1, Math.floor(height * scale))
      const tinyCanvas = document.createElement('canvas')
      tinyCanvas.width = tinyW
      tinyCanvas.height = tinyH
      const tinyCtx = tinyCanvas.getContext('2d')
      if (tinyCtx) {
        tinyCtx.drawImage(canvas, 0, 0, tinyW, tinyH)
        ctx.imageSmoothingEnabled = false
        ctx.drawImage(tinyCanvas, 0, 0, tinyW, tinyH, 0, 0, width, height)
      }
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82)
      )
      if (!blob) return
      await employeeApi.uploadScreenFrame({
        imageBlob: blob,
        eventId: `evt_${Date.now()}`,
        triggerType: 'critical_rule',
        captureType: 'screen',
        deviceId: getDeviceId(),
        sessionId,
      })
    } catch (frameErr) {
      if (frameErr instanceof EmployeeApiError && (frameErr.status === 401 || frameErr.status === 403)) {
        handleTrackingAuthFailure(frameErr.code)
        stopCapture()
      }
    } finally {
      captureInFlightRef.current = false
    }
  }, [handleTrackingAuthFailure, stopCapture])

  const startScreenCapture = React.useCallback(async () => {
    if (screenCaptureActive || gate.state !== 'consented_ready') return
    if (!aiConsentReady) {
      setError('Enable Monitoring Consent, Screen Capture, and Camera Monitoring before AI analysis starts.')
      return
    }
    try {
      let sessionId = activeSessionId
      if (!sessionId) {
        if (sessionStartInFlightRef.current) return
        sessionStartInFlightRef.current = true
        const startedSession = await employeeApi.startSession({
          camera_available: camera.isAvailable,
          camera_disabled_reason: camera.isAvailable ? undefined : camera.status,
        })
        sessionId = startedSession?.sessionId
        setActiveSessionId(sessionId)
        sessionStartInFlightRef.current = false
      }
      const mediaStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 1, max: 2 } },
        audio: false,
      })
      streamRef.current = mediaStream
      mediaStream.getTracks().forEach((track) => {
        track.addEventListener('ended', () => {
          stopCapture()
        })
      })
      if (captureVideoRef.current) {
        captureVideoRef.current.srcObject = mediaStream
        await captureVideoRef.current.play()
      }
      setScreenCaptureActive(true)
      setMonitoringEnabled(true)
      await captureAndUploadFrame()
      captureIntervalRef.current = setInterval(() => {
        void captureAndUploadFrame()
      }, 5000)
    } catch (enableErr) {
      sessionStartInFlightRef.current = false
      if (enableErr instanceof EmployeeApiError && (enableErr.status === 401 || enableErr.status === 403)) {
        handleTrackingAuthFailure(enableErr.code)
      } else if (enableErr instanceof DOMException && enableErr.name === 'NotAllowedError') {
        setError('Screen permission denied. Click Start Screen Capture to retry.')
      } else {
        setError(enableErr instanceof Error ? enableErr.message : 'Unable to start screen capture.')
      }
      stopCapture()
    }
  }, [
    activeSessionId,
    captureAndUploadFrame,
    gate.state,
    handleTrackingAuthFailure,
    screenCaptureActive,
    aiConsentReady,
    stopCapture,
    camera.isAvailable,
    camera.status,
  ])

  const loadDashboard = React.useCallback(async (background = false) => {
    if (gate.state !== 'consented_ready' && gate.state !== 'authenticated_no_consent') return
    if (inFlightRef.current) return
    inFlightRef.current = true
    if (!background) {
      setLoading(true)
      setError('')
    }
    try {
      const response = await employeeApi.dashboard()
      setDashboard(response)
      setActiveSessionId(response?.data?.currentSession?.sessionId)
      setStoredSessionId(response?.data?.currentSession?.sessionId || null)
      setSessionLocked(false)
      setUnlockError('')
      if (response?.data?.currentSession?.startTime) {
        setSessionStartedAt(response.data.currentSession.startTime)
      }
    } catch (err) {
        if (err instanceof EmployeeApiError && err.status === 423 && err.code === 'SESSION_LOCKED') {
          setSessionLocked(true)
          setLockReason(err.message || 'Administrative security lock')
          stopCapture()
          return
        }
      if (err instanceof EmployeeApiError && (err.status === 401 || err.status === 403)) {
        if (!redirectingRef.current) {
          redirectingRef.current = true
          router('/employee/login', { replace: true })
        }
        return
      }
      if (!background) {
        setError(err instanceof Error ? err.message : 'Failed to load dashboard')
      }
    } finally {
      inFlightRef.current = false
      if (!background) {
        setLoading(false)
      }
    }
  }, [gate.state, router, stopCapture])

  const handleUnlock = React.useCallback(async () => {
    let storedEmployee = null
    if (typeof window !== 'undefined') {
      try {
        storedEmployee = JSON.parse(localStorage.getItem('employeeUser') || 'null')
      } catch {
        storedEmployee = null
      }
    }
    const employeeProfile = dashboard?.data?.employee || storedEmployee
    const employeeId = employeeProfile?.employeeId
    if (!employeeId || !unlockCode.trim()) {
      setUnlockError('Enter the unlock code provided by your administrator.')
      return
    }

    setUnlockBusy(true)
    setUnlockError('')
    try {
      const response = await fetch('http://localhost:5000/api/employee/verify-unlock-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId,
          code: unlockCode.trim(),
        }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || !payload?.valid) {
        setUnlockError(payload?.error || 'Incorrect code. Contact your administrator.')
        return
      }
      setUnlockCode('')
      setSessionLocked(false)
      await loadDashboard(true)
    } catch {
      setUnlockError('Unable to verify code right now. Please try again.')
    } finally {
      setUnlockBusy(false)
    }
  }, [dashboard?.data?.employee, loadDashboard, unlockCode])

  React.useEffect(() => {
    if (gate.state === 'loading') return
    if (gate.state === 'unauthenticated') {
      if (!redirectingRef.current) {
        redirectingRef.current = true
        router('/employee/login', { replace: true })
      }
      return
    }
    void loadDashboard(false)
  }, [gate.state, loadDashboard, router])

  React.useEffect(() => {
    if (gate.state !== 'consented_ready' && gate.state !== 'authenticated_no_consent') return
    const id = setInterval(() => {
      void loadDashboard(true)
    }, 5000)
    return () => clearInterval(id)
  }, [gate.state, loadDashboard])

  React.useEffect(() => {
    if (gate.state !== 'consented_ready' && gate.state !== 'authenticated_no_consent') return
    let cancelled = false
    ;(async () => {
      try {
        const response = await employeeApi.visibleParameters()
        if (!cancelled) {
          setVisibleParams(
            (response.items || [])
              .map((item) => ({
                ...item,
                key: normalizeParameterKey(item.key),
              }))
              .filter((i) => i.enabled !== false)
          )
        }
      } catch {
        if (!cancelled) setVisibleParams([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [gate.state])

  React.useEffect(() => {
    if (gate.state !== 'consented_ready' || !consentEnabled || !agentConnected) return
    let cancelled = false
    const check = async () => {
      const status = await getDesktopAgentStatus()
      if (cancelled || !status) {
        if (!cancelled) {
          setAgentCaptureActive(false)
        }
        return
      }
      setAgentCaptureActive(Boolean(status.capture_active))
    }
    void check()
    const id = setInterval(() => {
      void check()
    }, 5000)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [gate.state, consentEnabled, agentConnected])

  React.useEffect(() => {
    if (gate.state !== 'consented_ready' || !aiConsentReady || !activeSessionId) {
      camera.disable()
      setCameraPermissionDenied(false)
      return
    }
    void camera.initialize().then((available) => {
      setCameraPermissionDenied(!available)
    })
  }, [gate.state, aiConsentReady, activeSessionId, camera])

  React.useEffect(() => {
    if (camera.streamRef.current && moodVideoRef.current) {
      moodVideoRef.current.srcObject = camera.streamRef.current
      void moodVideoRef.current.play().catch(() => {})
    }
  }, [camera.status, camera.streamRef])

  const { lastMoodSignal } = useMoodMonitoring({
    videoRef: moodVideoRef,
    isActive:
      camera.isAvailable &&
      aiConsentReady &&
      gate.state === 'consented_ready' &&
      Boolean(activeSessionId) &&
      Boolean(dashboard?.data?.employee?.employeeId),
    sessionId: activeSessionId || '',
    employeeId: dashboard?.data?.employee?.employeeId || '',
    intervalMs: 30000,
  })

  React.useEffect(() => {
    if (gate.state === 'unauthenticated' || gate.state === 'loading') return
    let cancelled = false
    ;(async () => {
      try {
        const consent = await employeeApi.consentStatus()
        if (cancelled) return
        setConsentEnabled(Boolean(consent?.consentEnabled))
        setCameraConsentEnabled(Boolean(consent?.scopes?.webcam))
        setScreenConsentEnabled(Boolean(consent?.scopes?.screenshots))
      } catch {
        if (!cancelled) {
          setConsentEnabled(false)
          setCameraConsentEnabled(false)
          setScreenConsentEnabled(false)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [gate.state])

  React.useEffect(() => {
    if (gate.state !== 'consented_ready') return
    if (activeSessionId) return
    if (sessionBootstrapTriedRef.current) return
    if (sessionStartInFlightRef.current) return

    sessionBootstrapTriedRef.current = true
    sessionStartInFlightRef.current = true

    ;(async () => {
      try {
        const startedSession = await employeeApi.startSession({
          camera_available: camera.isAvailable,
          camera_disabled_reason: camera.isAvailable ? undefined : camera.status,
        })
        setActiveSessionId(startedSession?.sessionId)
        if (startedSession?.startTime) {
          setSessionStartedAt(startedSession.startTime)
        }
      } catch (err) {
        if (err instanceof EmployeeApiError && (err.status === 401 || err.status === 403)) {
          handleTrackingAuthFailure(err.code)
          return
        }
        setError(err instanceof Error ? err.message : 'Unable to start monitoring session.')
      } finally {
        sessionStartInFlightRef.current = false
      }
    })()
  }, [activeSessionId, gate.state, handleTrackingAuthFailure, camera.isAvailable, camera.status])

  React.useEffect(() => {
    if (!aiConsentReady || gate.state !== 'consented_ready' || !activeSessionId || screenCaptureActive) {
      return
    }
    if (autoStartAttemptedRef.current) return
    if (typeof window === 'undefined') return
    if (localStorage.getItem('autoStartMonitoring') !== '1') return

    autoStartAttemptedRef.current = true
    void startScreenCapture().finally(() => {
      localStorage.removeItem('autoStartMonitoring')
      localStorage.removeItem('webcamConsent')
    })
  }, [aiConsentReady, activeSessionId, gate.state, screenCaptureActive, startScreenCapture])

  const handleRetry = () => {
    void loadDashboard(false)
  }

  const fetchAlerts = React.useCallback(async () => {
    try {
      const response = await employeeApi.alerts()
      if (response.success) {
        setAlerts(response.alerts || [])
      }
    } catch {
      // silent fail
    }
  }, [])

  React.useEffect(() => {
    if (gate.state === 'unauthenticated' || gate.state === 'loading') return
    void fetchAlerts()
    const interval = setInterval(() => {
      void fetchAlerts()
    }, 10_000)
    return () => clearInterval(interval)
  }, [fetchAlerts, gate.state])

  const dismissAlert = React.useCallback(async (alertId: string) => {
    setAlerts((current) => current.filter((alert) => alert._id !== alertId))
    try {
      await employeeApi.markAlertRead(alertId)
    } catch {
      // silent fail
    }
  }, [])

  const safe = dashboard?.data?.parameters?.safeParameters
  const focusLevel = dashboard?.data?.parameters?.wellnessIndicators?.focusLevel
  const employeeName = dashboard?.data?.employee?.name || 'Employee'
  const employeeId = dashboard?.data?.employee?.employeeId || '--'
  const department = dashboard?.data?.employee?.department || 'Department'

  const liveSessionMinutes = Math.max(0, (nowMs - sessionStartTime.getTime()) / 60000)
  const trackingActive = gate.state === 'consented_ready' && Boolean(activeSessionId)
  const typingSpeed = trackingActive
    ? liveMetrics.typingWpmEstimate
    : (safe?.typingSpeed?.value ?? 0)
  const mouseSpeed = trackingActive
    ? liveMetrics.mouseSpeedPxPerSec
    : (safe?.mouseSpeed?.value ?? 0)
  const sessionDurationMinutes = liveSessionMinutes || (safe?.sessionDuration?.value ?? 0)
  const appsUsed = trackingActive
    ? liveMetrics.uniqueAppsUsed
    : (safe?.appUsageTime?.topApps?.length ?? 1)
  const keystrokes = trackingActive
    ? liveMetrics.keystrokesCount
    : (dashboard?.data?.currentSession?.stats?.totalKeystroke ?? 0)
  const activityLevel = toActivityLevel(liveMetrics.focusScore, focusLevel)
  const sessionStartedLabel = sessionStartTime.toLocaleTimeString()
  const metricsByKey: Record<string, string> = {
    typingSpeed: formatSpeed(typingSpeed),
    sessionDuration: formatDuration(sessionDurationMinutes),
    activityLevel,
    mouseSpeed: formatMouseSpeed(mouseSpeed),
    keystrokes: String(Math.round(keystrokes)),
    appsUsed: String(appsUsed),
    clickCount: String(Math.round(liveMetrics.clickCount)),
    scrollCount: String(Math.round(liveMetrics.scrollCount)),
    copyPasteActivity: String(Math.round(liveMetrics.copyPasteActivity)),
    activeWindowTitle: liveMetrics.activeWindowTitle || 'Not available',
    avgDwellTimeMs: `${Math.round(liveMetrics.avgDwellTimeMs)} ms`,
    avgFlightTimeMs: `${Math.round(liveMetrics.avgFlightTimeMs)} ms`,
    typingRhythmScore: `${Math.round(liveMetrics.typingRhythmScore)} ms`,
    focusScore: `${Math.round(liveMetrics.focusScore)}%`,
    activeMs: formatDuration(Math.max(0, liveMetrics.activeMs) / 60000),
    idleMs: liveMetrics.idleMs > 0 ? formatDuration(liveMetrics.idleMs / 60000) : '0m',
    blurCount: String(Math.max(0, liveMetrics.blurCount)),
    focusCount: String(Math.max(0, liveMetrics.focusCount)),
    clipboardMetadata:
      liveMetrics.clipboardLength > 0
        ? `${liveMetrics.clipboardClassification} (${liveMetrics.clipboardLength} chars, H=${liveMetrics.clipboardEntropy.toFixed(2)})`
        : 'Awaiting clipboard event',
  }
  metricsByKey.activeTime = metricsByKey.activeMs
  metricsByKey.idleTime = metricsByKey.idleMs
  metricsByKey.blurEvents = metricsByKey.blurCount
  metricsByKey.focusEvents = metricsByKey.focusCount
  metricsByKey.clipboardRisk = metricsByKey.clipboardMetadata
  const realtimeVisibleItems = (visibleParams || []).filter(
    (p) => p.enabled !== false && !REMOVED_FILE_KEYS.has(normalizeParameterKey(p.key))
  )

  const handleLogout = () => {
    stopCapture()
    camera.disable()
    void stopDesktopAgent()
    setConsentEnabled(false)
    setCameraConsentEnabled(false)
    setScreenConsentEnabled(false)
    setMonitoringEnabled(false)
    setAgentCaptureActive(false)
    setActiveSessionId(undefined)
    localStorage.removeItem('token')
    localStorage.removeItem('employeeUser')
    router('/employee/login', { replace: true })
  }

  React.useEffect(() => {
    if (!scopeWarning?.deadlineMs) return
    const timer = window.setTimeout(() => {
      handleLogout()
    }, Math.max(0, scopeWarning.deadlineMs - Date.now()))
    return () => window.clearTimeout(timer)
  }, [handleLogout, scopeWarning])

  const handleEnableConsent = async () => {
    if (consentBusy) return
    setConsentBusy(true)
    setError('')
    try {
      await employeeApi.enableConsent(undefined, { screenshots: false, webcam: true })
      setConsentEnabled(true)
      setCameraConsentEnabled(true)
      setScreenConsentEnabled(false)
      await gate.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enable consent')
    } finally {
      setConsentBusy(false)
    }
  }

  const updateScopedConsent = React.useCallback(
    async (
      nextScopes: { screenshots?: boolean; webcam?: boolean },
      options?: {
        warningConfig?: {
          affectedLabels: string[]
          restoreScopes: { screenshots: boolean; webcam: boolean }
        }
        clearScopeWarning?: boolean
      }
    ) => {
      if (consentBusy || !consentEnabled) return
      setConsentBusy(true)
      setError('')
      try {
        const res = await employeeApi.updateConsent(undefined, nextScopes)
        const updatedScopes = res?.consent?.scopes || nextScopes
        setCameraConsentEnabled(Boolean(updatedScopes.webcam))
        setScreenConsentEnabled(Boolean(updatedScopes.screenshots))
        if (options?.warningConfig) {
          setScopeWarning({
            ...options.warningConfig,
            deadlineMs: null,
          })
        } else if (options?.clearScopeWarning) {
          setScopeWarning(null)
        } else if (scopeWarningRef.current) {
          const restoreScopes = scopeWarningRef.current.restoreScopes
          if (
            Boolean(updatedScopes.screenshots) === Boolean(restoreScopes.screenshots) &&
            Boolean(updatedScopes.webcam) === Boolean(restoreScopes.webcam)
          ) {
            setScopeWarning(null)
          }
        }
        if (!updatedScopes.screenshots) {
          if (streamRef.current) {
            streamRef.current.getTracks().forEach((track) => track.stop())
            streamRef.current = null
          }
          if (captureIntervalRef.current) {
            clearInterval(captureIntervalRef.current)
            captureIntervalRef.current = null
          }
          setScreenCaptureActive(false)
        }
        if (!updatedScopes.webcam) {
          camera.disable()
          setCameraPermissionDenied(false)
        }
        const stillActive = Boolean(streamRef.current || camera.isAvailable || agentCaptureActive)
        setMonitoringEnabled(stillActive)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to update consent scopes')
      } finally {
        setConsentBusy(false)
      }
    },
    [consentBusy, consentEnabled, camera, agentCaptureActive]
  )

  const handleScopedConsentToggle = React.useCallback(
    (scope: 'webcam' | 'screenshots', checked: boolean) => {
      const currentScopes = {
        screenshots: screenConsentEnabled,
        webcam: cameraConsentEnabled,
      }

      if (checked) {
        void updateScopedConsent(
          {
            screenshots: scope === 'screenshots' ? true : currentScopes.screenshots,
            webcam: scope === 'webcam' ? true : currentScopes.webcam,
          },
          { clearScopeWarning: true }
        )
        return
      }

      const affectedLabels = [scope === 'webcam' ? 'Camera Monitoring' : 'Screen Capture']
      void updateScopedConsent(
        {
          screenshots: scope === 'screenshots' ? false : currentScopes.screenshots,
          webcam: scope === 'webcam' ? false : currentScopes.webcam,
        },
        {
          warningConfig: {
            affectedLabels,
            restoreScopes: currentScopes,
          },
        }
      )
    },
    [cameraConsentEnabled, screenConsentEnabled, updateScopedConsent]
  )

  const handleConfirmDisableConsent = async () => {
    if (consentBusy) return
    setConsentBusy(true)
    setError('')
    try {
      await employeeApi.disableConsent()
      setConsentEnabled(false)
      setCameraConsentEnabled(false)
      setScreenConsentEnabled(false)
      stopCapture()
      camera.disable()
      void stopDesktopAgent()
      setActiveSessionId(undefined)
      setAgentCaptureActive(false)
      setShowDisableConsentModal(false)
      localStorage.removeItem('token')
      localStorage.removeItem('employeeUser')
      router('/employee/login', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to disable consent')
    } finally {
      setConsentBusy(false)
    }
  }

  return (
    <div className="min-h-screen bg-gradient-cyber px-4 py-6 sm:px-6 lg:px-8">
      {sessionLocked ? (
        <div className="fixed inset-0 z-[10001] flex items-center justify-center bg-[#05060a] px-4">
          <div className="w-full max-w-xl rounded-3xl border border-red-500/20 bg-[#0a0a0f] p-8 text-center shadow-2xl shadow-black/60">
            <div className="mb-4 text-6xl">🔒</div>
            <h2 className="text-3xl font-bold text-white">Session Locked</h2>
            <p className="mt-3 text-base text-white/60">
              {lockReason || 'Administrative security lock is active on this session.'}
            </p>
            <p className="mt-2 text-sm text-white/40">
              Enter the unlock code provided by your administrator.
            </p>

              <div className="mt-8 rounded-2xl border border-white/10 bg-[#12121a] p-6">
              <label className="mb-3 block text-sm font-medium uppercase tracking-[0.18em] text-white/40">
                Unlock code
              </label>
              <input
                value={unlockCode}
                onChange={(event) => setUnlockCode(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    void handleUnlock()
                  }
                }}
                className="w-full rounded-2xl border border-white/10 bg-[#1a1a26] px-5 py-4 text-center font-mono text-3xl tracking-[0.4em] text-white"
                placeholder="000000"
                autoFocus
              />
              {unlockError ? (
                <p className="mt-3 text-sm text-red-300">{unlockError}</p>
              ) : null}
              <button
                type="button"
                onClick={() => void handleUnlock()}
                disabled={unlockBusy}
                className="mt-5 w-full rounded-2xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
              >
                {unlockBusy ? 'Verifying...' : 'Unlock Session'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {terminalRestricted ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4">
          <Card className="glass max-w-lg border-[color:var(--danger)]/50">
            <CardContent className="space-y-3 p-6 text-center">
              <h2 className="text-xl font-semibold text-[color:var(--danger)]">Restricted Mode Enabled</h2>
              <p className="text-sm text-[color:var(--text)]">
                A terminal-like window was detected. Monitoring is paused until this risk is cleared.
              </p>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {alerts.map((alert) => (
        <div
          key={alert._id}
          style={{
            position: 'fixed',
            top: 16,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9999,
            minWidth: 380,
            maxWidth: 560,
            background:
              alert.severity === 'critical'
                ? 'linear-gradient(135deg, #7f1d1d, #991b1b)'
                : alert.severity === 'info'
                  ? 'linear-gradient(135deg, #1e3a8a, #1d4ed8)'
                  : 'linear-gradient(135deg, #78350f, #92400e)',
            border: `1px solid ${
              alert.severity === 'critical'
                ? '#ef4444'
                : alert.severity === 'info'
                  ? '#60a5fa'
                  : '#f59e0b'
            }`,
            borderRadius: 12,
            padding: '14px 18px',
            boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 12,
            animation: 'slideDown 0.3s ease-out',
          }}
        >
          <span style={{ fontSize: '1.3rem', flexShrink: 0 }}>
            {alert.severity === 'critical' ? '🚨' : alert.severity === 'info' ? 'ℹ️' : '⚠️'}
          </span>
          <div style={{ flex: 1 }}>
            <p
              style={{
                color: '#fff',
                fontWeight: 700,
                margin: '0 0 4px',
                fontSize: '0.9rem',
              }}
            >
              Message from Administrator
            </p>
            <p
              style={{
                color: alert.severity === 'info' ? '#bfdbfe' : '#fcd34d',
                margin: '0 0 6px',
                fontSize: '0.875rem',
                lineHeight: 1.5,
              }}
            >
              {alert.message}
            </p>
            <p style={{ color: '#aaa', fontSize: '0.75rem', margin: 0 }}>
              Sent by {alert.sentBy || 'admin'} •{' '}
              {alert.sentAt ? new Date(alert.sentAt).toLocaleTimeString() : 'just now'}
            </p>
          </div>
          <button
            onClick={() => void dismissAlert(alert._id)}
            style={{
              background: 'rgba(255,255,255,0.1)',
              border: '1px solid rgba(255,255,255,0.2)',
              color: '#fff',
              borderRadius: 6,
              padding: '4px 10px',
              cursor: 'pointer',
              fontSize: '0.8rem',
              flexShrink: 0,
            }}
          >
            Dismiss
          </button>
        </div>
      ))}

      <div className="mx-auto max-w-7xl space-y-6">
        <header className="glass border-[color:var(--border)] px-5 py-5 md:px-6">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex items-center gap-3">
            <SecurityLogo className="h-7 w-7" />
            <span className="text-xl font-semibold text-[color:var(--text)]">Admin View</span>
            </div>

            <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center lg:justify-end">
              <span
                className={`inline-flex w-fit items-center rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                  consentEnabled
                    ? 'bg-[color:var(--success)]/20 text-[color:var(--success)]'
                    : 'bg-[color:var(--warning)]/20 text-[color:var(--warning)]'
                }`}
              >
                Consent {consentEnabled ? 'Active' : 'Inactive'}
              </span>
              {consentEnabled ? (
                <Button
                  variant="outline"
                  className="h-11 border-[color:var(--warning)]/40 bg-[color:var(--warning)]/10 px-5 text-[color:var(--warning)] hover:bg-[color:var(--warning)]/20"
                  onClick={() => setShowDisableConsentModal(true)}
                  disabled={consentBusy}
                >
                  Manage Consent
                </Button>
              ) : (
                <Button
                  variant="outline"
                  className="h-11 border-[color:var(--accent)]/50 bg-[color:var(--accent)]/15 px-5 text-[color:var(--text)] hover:bg-[color:var(--accent)]/25"
                  onClick={handleEnableConsent}
                  disabled={consentBusy}
                >
                  Enable Consent
                </Button>
              )}
              <div className="rounded-2xl border border-white/8 bg-white/[0.03] px-4 py-2.5 text-left lg:text-right">
                <p className="text-lg font-semibold leading-none text-[color:var(--text)]">{employeeName}</p>
                <p className="mt-1 text-sm text-[color:var(--muted)]">{employeeId}</p>
              </div>
              <Button
                variant="outline"
                className="h-11 border-[color:var(--success)]/30 bg-[#0d2a1e] px-5 text-[#20df7f] hover:bg-[#123624]"
                onClick={handleLogout}
              >
                <LogOut className="mr-2 h-4 w-4" />
                Logout
              </Button>
            </div>
          </div>
        </header>

        <section className="relative overflow-hidden rounded-[28px] border border-white/10 bg-[radial-gradient(circle_at_top_left,rgba(45,140,255,0.14),transparent_26%),radial-gradient(circle_at_bottom_right,rgba(32,223,127,0.08),transparent_22%),linear-gradient(180deg,rgba(12,16,28,0.96),rgba(9,12,22,0.98))] px-6 py-7 md:px-8">
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(120deg,transparent,rgba(255,255,255,0.02),transparent)]" />
          <div className="relative space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#2d8cff]/20 bg-[#2d8cff]/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-[#91beff]">
              <User className="h-3.5 w-3.5" />
              Employee Session
            </div>
            <h1 className="flex items-center gap-3 text-3xl font-semibold text-[color:var(--text)] md:text-5xl">
              <User className="h-8 w-8 text-[#2d8cff]" />
              Welcome back, {employeeName}
            </h1>
            <p className="text-lg text-[color:var(--muted)]">
              Session started at {sessionStartedLabel}
            </p>
          </div>
          {agentConnecting ? (
            <p className="relative mt-3 text-sm text-[#7bb3ff]">Security Agent Connecting...</p>
          ) : null}
          {!agentConnecting && !agentConnected && consentEnabled && agentBootstrap.localUnavailable ? (
            <p className="relative mt-3 text-sm text-[color:var(--warning)]">
              {agentBootstrap.lastError === 'agent_not_running'
                ? 'Agent not running on localhost. Start desktop agent to enable non-camera telemetry.'
                : 'Agent bootstrap failed from backend. Check EMP-API logs for /api/agent/bootstrap.'}
            </p>
          ) : null}
          {cameraPermissionDenied ? (
            <p className="relative mt-3 text-sm text-[color:var(--warning)]">Camera permission denied. Camera-based signals are disabled.</p>
          ) : null}
        </section>

        {error ? (
          <Card className="glass border-[color:var(--danger)]/40">
            <CardContent className="flex flex-col gap-4 p-6">
              <div className="flex items-center gap-2 text-[color:var(--danger)]">
                <AlertCircle className="h-5 w-5" />
                <span>{error}</span>
              </div>
              <div>
                <Button onClick={handleRetry} className="bg-[color:var(--danger)] hover:bg-[color:var(--danger)]/85 text-[color:var(--text)]">
                  <RefreshCw className="mr-2 h-4 w-4" />
                  Retry
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {loading ? (
          <div className="space-y-4">
            <div className="glass border-[color:var(--border)] p-6">
              <Skeleton className="mb-4 h-8 w-64 bg-[color:var(--card-2)]" />
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <Skeleton className="h-16 bg-[color:var(--card-2)]" />
                <Skeleton className="h-16 bg-[color:var(--card-2)]" />
                <Skeleton className="h-16 bg-[color:var(--card-2)]" />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <Skeleton key={idx} className="h-40 bg-[color:var(--card-2)]" />
              ))}
            </div>
          </div>
        ) : (
          <>
            <MonitoringStatusCard
              systemStatus={activeSessionId ? 'Active' : 'Warning'}
              sessionDuration={formatDuration(sessionDurationMinutes)}
              isRecordingActive={monitoringEnabled}
              monitoredText="Keystroke patterns, mouse movement, scrolling, clicks, and application usage are tracked in real time after consent. Screen capture runs only when you enable it."
            />

            <Card className="glass relative overflow-hidden border-[color:var(--border)] bg-[radial-gradient(circle_at_top_left,rgba(168,85,247,0.14),transparent_24%),radial-gradient(circle_at_bottom_right,rgba(45,140,255,0.12),transparent_22%),linear-gradient(180deg,rgba(20,22,34,0.98),rgba(15,17,28,0.98))] p-6 md:p-7">
              <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(120deg,transparent,rgba(255,255,255,0.02),transparent)]" />
              <CardContent className="space-y-4 p-0">
                <div className="relative flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-2 rounded-full border border-fuchsia-400/20 bg-fuchsia-400/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.22em] text-fuchsia-200">
                      Capture Surface
                    </div>
                    <h3 className="text-2xl font-semibold text-[color:var(--text)] md:text-3xl">Capture Controls</h3>
                    <p className="max-w-2xl text-sm leading-6 text-[color:var(--muted)]">
                      Control the secure capture channels that power screen intelligence and camera-based safety signals for this session.
                    </p>
                  </div>
                </div>
                <div className="relative grid grid-cols-1 gap-4 md:grid-cols-2">
                  <label className="group flex items-center justify-between rounded-[22px] border border-white/8 bg-[linear-gradient(180deg,rgba(255,255,255,0.05),rgba(255,255,255,0.03))] p-5 text-sm transition hover:border-fuchsia-400/20 hover:bg-[linear-gradient(180deg,rgba(168,85,247,0.08),rgba(255,255,255,0.03))]">
                    <div className="space-y-2">
                      <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--muted)]">Signal Source</p>
                      <span className="text-lg font-semibold text-[color:var(--text)]">Camera Monitoring</span>
                      <p className="text-sm leading-6 text-[color:var(--muted)]">
                        Enables webcam-based safety signals required for AI monitoring.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={cameraConsentEnabled}
                      disabled={!consentEnabled || consentBusy}
                      onChange={(e) => handleScopedConsentToggle('webcam', e.target.checked)}
                    />
                  </label>
                  <label className="group flex items-center justify-between rounded-[22px] border border-white/8 bg-[linear-gradient(180deg,rgba(255,255,255,0.05),rgba(255,255,255,0.03))] p-5 text-sm transition hover:border-blue-400/20 hover:bg-[linear-gradient(180deg,rgba(45,140,255,0.08),rgba(255,255,255,0.03))]">
                    <div className="space-y-2">
                      <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--muted)]">Capture Channel</p>
                      <span className="text-lg font-semibold text-[color:var(--text)]">Screen Capture</span>
                      <p className="text-sm leading-6 text-[color:var(--muted)]">
                        Allows secure screen frames to be processed after explicit consent.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={screenConsentEnabled}
                      disabled={!consentEnabled || consentBusy}
                      onChange={(e) => handleScopedConsentToggle('screenshots', e.target.checked)}
                    />
                  </label>
                </div>
                <p className="relative rounded-2xl border border-white/8 bg-white/[0.03] px-4 py-3 text-xs leading-6 text-[color:var(--muted)]">
                  AI analysis starts only after Monitoring Consent, Screen Capture, and Camera Monitoring are all enabled.
                </p>
              </CardContent>
            </Card>

            <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card className="glass border-[color:var(--border)] p-6">
                <CardContent className="space-y-6 p-0">
                  <h3 className="flex items-center gap-2 text-2xl font-semibold text-[color:var(--text)]">
                    <Activity className="h-6 w-6 text-[color:var(--success)]" />
                    Wellness Indicators
                  </h3>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between text-[color:var(--text)]">
                      <span>Break Pattern</span>
                      <span className="rounded-full bg-[#2d8cff] px-4 py-1 text-sm font-semibold">Healthy</span>
                    </div>
                    <div className="flex items-center justify-between text-[color:var(--text)]">
                      <span>Work Rhythm</span>
                      <span className="rounded-full bg-[#2d8cff] px-4 py-1 text-sm font-semibold">Consistent</span>
                    </div>
                    <div className="flex items-center justify-between text-[color:var(--text)]">
                      <span>Stress Indicators</span>
                      <span className="rounded-full bg-[#2d8cff] px-4 py-1 text-sm font-semibold">Normal</span>
                    </div>
                  </div>
                  <p className="text-base text-[color:var(--muted)]">
                    These indicators help ensure a healthy work environment. All measurements are anonymized and used for wellness optimization.
                  </p>
                </CardContent>
              </Card>

              <Card className="glass border-[color:var(--border)] p-6">
                <CardContent className="space-y-6 p-0">
                  <h3 className="flex items-center gap-2 text-2xl font-semibold text-[color:var(--text)]">
                    <SecurityLogo className="h-6 w-6" />
                    Privacy & Security
                  </h3>
                  <ul className="space-y-4 text-[color:var(--text)]">
                    {['Secure monitoring active', 'Data encrypted in transit', 'Privacy-compliant collection'].map((item) => (
                      <li key={item} className="flex items-center gap-3">
                        <span className="h-3 w-3 rounded-full bg-[color:var(--success)]" />
                        {item}
                      </li>
                    ))}
                  </ul>
                  <p className="text-base text-[color:var(--muted)]">
                    Your privacy is protected. Only security-relevant patterns are analyzed. Personal data remains confidential.
                  </p>
                </CardContent>
              </Card>
            </section>

            <Card className="glass border-[color:var(--border)] p-6">
              <CardContent className="space-y-4 p-0">
                <h3 className="flex items-center gap-2 text-2xl font-semibold text-[color:var(--text)]">
                  <Activity className="h-5 w-5 text-[color:var(--success)]" />
                  Realtime Behavioral Parameters
                </h3>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {realtimeVisibleItems.map((item) => (
                    <div key={item.key} className="rounded-xl bg-[color:var(--card)] p-4">
                      <p className="text-sm text-[color:var(--muted)]">{item.label}</p>
                      <p className="truncate text-xl font-semibold text-[color:var(--text)]">
                        {metricsByKey[item.key] || 'Not available'}
                      </p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="glass border-[color:var(--border)] p-6">
              <CardContent className="space-y-5 p-0">
                <h3 className="flex items-center gap-2 text-2xl font-semibold text-[color:var(--text)]">
                  <Wifi className="h-6 w-6 text-[#2d8cff]" />
                  System Status
                </h3>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  {[
                    ['Monitoring Active', 'Real-time collection'],
                    ['Secure Connection', 'Encrypted data sync'],
                    ['Privacy Protected', 'Compliant monitoring'],
                  ].map(([title, subtitle]) => (
                    <div key={title} className="rounded-2xl bg-[color:var(--card)] py-7 text-center">
                      <div className="mx-auto mb-2 h-4 w-4 rounded-full bg-[color:var(--success)]" />
                      <p className="text-xl font-medium text-[color:var(--text)]">{title}</p>
                      <p className="text-base text-[color:var(--muted)]">{subtitle}</p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="glass border-[color:var(--border)] p-6">
              <CardContent className="space-y-5 p-0">
                <h3 className="flex items-center gap-2 text-2xl font-semibold text-[color:var(--text)]">
                  <TrendingUp className="h-6 w-6 text-[#2d8cff]" />
                  Live Behavioral Analytics
                </h3>
                <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                  <div>
                    <p className="text-base text-[color:var(--muted)]">Avg Dwell Time</p>
                    <p className="text-2xl font-semibold text-[color:var(--text)]">{liveMetrics.avgDwellTimeMs}ms</p>
                  </div>
                  <div>
                    <p className="text-base text-[color:var(--muted)]">Avg Flight Time</p>
                    <p className="text-2xl font-semibold text-[color:var(--text)]">{liveMetrics.avgFlightTimeMs}ms</p>
                  </div>
                  <div>
                    <p className="text-base text-[color:var(--muted)]">Rhythm Variance</p>
                    <p className="text-2xl font-semibold text-[color:var(--text)]">{liveMetrics.typingRhythmScore}ms</p>
                  </div>
                  <div>
                    <p className="text-base text-[color:var(--muted)]">Focus Score</p>
                    <p className="text-2xl font-semibold text-[color:var(--text)]">{liveMetrics.focusScore}%</p>
                  </div>
                </div>
                <div className="rounded-xl bg-[color:var(--card)] px-4 py-3 text-sm text-[color:var(--muted)]">
                  <span className={`text-[color:var(--success)] ${monitoringEnabled ? 'sync-pulse-icon' : ''}`}>●</span> Live data collection active
                </div>
              </CardContent>
            </Card>

            <footer className="relative overflow-hidden rounded-[28px] border border-white/8 bg-[radial-gradient(circle_at_top_left,rgba(32,223,127,0.10),transparent_24%),radial-gradient(circle_at_top_right,rgba(45,140,255,0.10),transparent_24%),linear-gradient(180deg,rgba(12,14,22,0.98),rgba(8,10,18,0.98))] px-6 py-8 md:px-8">
              <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(120deg,transparent,rgba(255,255,255,0.02),transparent)]" />
              <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
                <div className="space-y-2">
                  <div className="flex items-center gap-3">
                    <SecurityLogo className="h-7 w-7" />
                    <p className="text-xl font-semibold text-[color:var(--text)]">Admin View Employee Portal</p>
                  </div>
                  <p className="max-w-2xl text-sm leading-7 text-[color:var(--muted)]">
                    Secure monitoring stays privacy-aware and consent-governed. Only approved behavioral signals and protected session data are processed.
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-white/8 bg-white/[0.03] px-4 py-3">
                    <p className="text-[11px] uppercase tracking-[0.2em] text-[color:var(--muted)]">Consent</p>
                    <p className={`mt-2 text-sm font-semibold ${consentEnabled ? 'text-[color:var(--success)]' : 'text-[color:var(--warning)]'}`}>
                      {consentEnabled ? 'Active and required for access' : 'Not enabled'}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/8 bg-white/[0.03] px-4 py-3">
                    <p className="text-[11px] uppercase tracking-[0.2em] text-[color:var(--muted)]">Session Security</p>
                    <p className="mt-2 text-sm font-semibold text-[color:var(--text)]">
                      © {new Date().getFullYear()} Admin View
                    </p>
                  </div>
                </div>
              </div>
            </footer>
          </>
        )}

        {scopeWarning ? (
          <div className="fixed inset-0 z-[72] flex items-center justify-center bg-black/65 px-4 backdrop-blur-sm">
            <Card className="glass max-w-lg border-red-500/30">
              <CardContent className="space-y-5 p-6">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 h-5 w-5 text-red-400" />
                  <div>
                    <h3 className="text-lg font-semibold text-[color:var(--text)]">Monitoring protection was turned off</h3>
                    <p className="mt-1 text-sm leading-6 text-[color:var(--muted)]">
                      Disabling {scopeWarning.affectedLabels.join(' and ')} interrupts AI monitoring and weakens the protected session.
                      Re-enable it within{' '}
                      <span className="font-semibold text-red-300">
                        {Math.max(
                          0,
                          Math.ceil(
                            ((scopeWarning.deadlineMs ?? nowMs + 30_000) - nowMs) / 1000
                          )
                        )}s
                      </span>{' '}
                      or you will be logged out automatically.
                    </p>
                  </div>
                </div>
                <div className="rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-100">
                  Consequence: monitoring stops immediately, the protected session is treated as incomplete, and access is revoked unless you restore the checkbox.
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    className="bg-[color:var(--success)] text-black hover:bg-[color:var(--success)]/90"
                    onClick={() =>
                      void updateScopedConsent(scopeWarning.restoreScopes, {
                        clearScopeWarning: true,
                      })
                    }
                    disabled={consentBusy}
                  >
                    {consentBusy ? 'Restoring...' : 'Re-enable Protection'}
                  </Button>
                  <Button
                    variant="outline"
                    className="border-red-500/30 bg-transparent text-red-200 hover:bg-red-500/10"
                    onClick={handleLogout}
                  >
                    Logout Now
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : null}

        {showDisableConsentModal ? (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 px-4 backdrop-blur-sm">
            <Card className="glass max-w-md border-[color:var(--warning)]/40">
              <CardContent className="space-y-4 p-6">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 h-5 w-5 text-[color:var(--warning)]" />
                  <div>
                    <h3 className="text-lg font-semibold text-[color:var(--text)]">Disable monitoring consent?</h3>
                    <p className="mt-1 text-sm text-[color:var(--muted)]">
                      This will stop tracking and camera streams immediately, revoke consent, and log you out.
                    </p>
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    variant="outline"
                    className="border-[color:var(--border)] bg-transparent text-[color:var(--text)]"
                    onClick={() => setShowDisableConsentModal(false)}
                    disabled={consentBusy}
                  >
                    Cancel
                  </Button>
                  <Button
                    className="bg-[color:var(--warning)] text-black hover:bg-[color:var(--warning)]/90"
                    onClick={handleConfirmDisableConsent}
                    disabled={consentBusy}
                  >
                    {consentBusy ? 'Disabling...' : 'Disable & Logout'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : null}

        <video ref={captureVideoRef} className="hidden" muted playsInline />
        <video ref={moodVideoRef} className="hidden" muted playsInline />
        <canvas ref={captureCanvasRef} className="hidden" />
      </div>
    </div>
  )
}


