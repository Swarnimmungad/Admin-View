'use client'

import { useCallback, useRef, useState } from 'react'

export type CameraStatus = 'idle' | 'initializing' | 'active' | 'disabled'

export interface CameraMonitoringState {
  status: CameraStatus
  isAvailable: boolean
  disable: () => void
  initialize: () => Promise<boolean>
  streamRef: React.MutableRefObject<MediaStream | null>
}

export function useCameraMonitoring(): CameraMonitoringState {
  const [status, setStatus] = useState<CameraStatus>('idle')
  const streamRef = useRef<MediaStream | null>(null)
  // Single-attempt gate. Never reset in-session.
  const hasAttempted = useRef(false)

  const disable = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    setStatus('disabled')
  }, [])

  const initialize = useCallback(async (): Promise<boolean> => {
    if (hasAttempted.current) {
      return status === 'active'
    }
    hasAttempted.current = true
    setStatus('initializing')

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 320 },
          height: { ideal: 240 },
          frameRate: { max: 5 },
        },
        audio: false,
      })
      streamRef.current = stream
      setStatus('active')
      return true
    } catch (error) {
      const err = error as Error
      console.warn('[CameraMonitoring] Camera unavailable, disabling:', err?.name || 'unknown')
      setStatus('disabled')
      return false
    }
  }, [status])

  return {
    status,
    isAvailable: status === 'active',
    disable,
    initialize,
    streamRef,
  }
}
