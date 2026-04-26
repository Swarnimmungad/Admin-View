'use client'

import React from 'react'
import { employeeTracker, type TrackerLiveMetrics } from '@/src/tracking/employeeTracker'

type UseBehavioralTrackingParams = {
  enabled: boolean
  employeeId?: string
  sessionId?: string
  visibleKeys?: string[]
  onAuthFailure?: (code?: string) => void
  onBatchSubmitted?: () => void
}

const DEFAULT_METRICS: TrackerLiveMetrics = {
  keystrokesCount: 0,
  mouseSpeedPxPerSec: 0,
  clickCount: 0,
  scrollCount: 0,
  activeMs: 0,
  idleMs: 0,
  typingWpmEstimate: 0,
  typingRhythmScore: 0,
  activeWindowTitle: typeof document !== 'undefined' ? document.title || 'Employee Portal' : 'Employee Portal',
  uniqueAppsUsed: 1,
  avgDwellTimeMs: 0,
  avgFlightTimeMs: 0,
  focusScore: 100,
  copyPasteActivity: 0,
  blurCount: 0,
  focusCount: 0,
  clipboardClassification: 'normal',
  clipboardEntropy: 0,
  clipboardLength: 0,
}

export function useBehavioralTracking({
  enabled,
  employeeId,
  sessionId,
  visibleKeys = [],
  onAuthFailure,
  onBatchSubmitted,
}: UseBehavioralTrackingParams) {
  const [liveMetrics, setLiveMetrics] = React.useState<TrackerLiveMetrics>(DEFAULT_METRICS)

  React.useEffect(() => {
    const unsub = employeeTracker.subscribe((next) => setLiveMetrics(next))
    return () => { unsub() }
  }, [])

  React.useEffect(() => {
    employeeTracker.start({
      enabled,
      employeeId,
      sessionId,
      visibleKeys,
      onAuthFailure,
      onBatchSubmitted,
    })
    return () => {
      if (!enabled) employeeTracker.stop()
    }
  }, [enabled, employeeId, onAuthFailure, onBatchSubmitted, sessionId, visibleKeys])

  React.useEffect(
    () => () => {
      employeeTracker.stop()
    },
    []
  )

  return {
    terminalRestricted: false,
    liveMetrics,
    clipboardCaptureEnabled: true,
    clipboardSupported: true,
    enableClipboardCapture: async () => true,
    disableClipboardCapture: () => undefined,
  }
}
