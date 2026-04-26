'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { analyzeMoodFromFrame, type MoodSignal } from '@/services/geminiMoodAnalyzer'
import { employeeApi } from '@/lib/api'

interface UseMoodMonitoringOptions {
  videoRef: React.RefObject<HTMLVideoElement>
  isActive: boolean
  sessionId: string
  employeeId: string
  intervalMs?: number
  onMoodSignal?: (signal: MoodSignal) => void
}

export function useMoodMonitoring({
  videoRef,
  isActive,
  sessionId,
  employeeId,
  intervalMs = 30000,
  onMoodSignal,
}: UseMoodMonitoringOptions) {
  const [lastMoodSignal, setLastMoodSignal] = useState<MoodSignal | null>(null)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const activeRef = useRef(isActive)
  const sessionIdRef = useRef(sessionId)
  const employeeIdRef = useRef(employeeId)

  useEffect(() => {
    activeRef.current = isActive
  }, [isActive])

  useEffect(() => {
    sessionIdRef.current = sessionId
  }, [sessionId])

  useEffect(() => {
    employeeIdRef.current = employeeId
  }, [employeeId])

  const captureAndAnalyze = useCallback(async () => {
    if (!activeRef.current || !videoRef.current || videoRef.current.readyState < 2) return
    if (!sessionIdRef.current || !employeeIdRef.current) return
    if (!canvasRef.current) {
      canvasRef.current = document.createElement('canvas')
    }
    try {
      const video = videoRef.current
      const canvas = canvasRef.current
      if (!canvas) return
      canvas.width = 160
      canvas.height = 120
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.drawImage(video, 0, 0, 160, 120)
      const frameBase64 = canvas
        .toDataURL('image/jpeg', 0.6)
        .replace('data:image/jpeg;base64,', '')
      const signal = await analyzeMoodFromFrame(frameBase64)
      if (!signal || signal.confidence < 0.3) return
      setLastMoodSignal(signal)
      onMoodSignal?.(signal)
      void employeeApi.submitMood({
        employeeId: employeeIdRef.current,
        sessionId: sessionIdRef.current,
        moodSignal: signal,
        timestamp: Date.now(),
      })
    } catch {
      // Never block monitoring for mood failures.
    }
  }, [videoRef, onMoodSignal])

  useEffect(() => {
    if (!isActive) {
      if (intervalRef.current) clearInterval(intervalRef.current)
      return
    }
    const initial = setTimeout(() => {
      void captureAndAnalyze()
    }, 3000)
    intervalRef.current = setInterval(() => {
      void captureAndAnalyze()
    }, intervalMs)
    return () => {
      clearTimeout(initial)
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [isActive, intervalMs, captureAndAnalyze])

  return { lastMoodSignal }
}
