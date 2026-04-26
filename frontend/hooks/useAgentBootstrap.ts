'use client'

import React from 'react'
import { bootstrapDesktopAgent } from '@/lib/agentBridge'
import { getDeviceId } from '@/lib/api'

type BootstrapState = {
  connecting: boolean
  connected: boolean
  localUnavailable: boolean
  lastError: string
  lastStatusCode?: number
  result: 'idle' | 'success' | 'fail'
}

export const useAgentBootstrap = ({
  enabled,
  token,
}: {
  enabled: boolean
  token: string | null
}) => {
  const [state, setState] = React.useState<BootstrapState>({
    connecting: false,
    connected: false,
    localUnavailable: false,
    lastError: '',
    lastStatusCode: undefined,
    result: 'idle',
  })
  const attemptedRef = React.useRef(false)

  React.useEffect(() => {
    if (!enabled || !token) return
    if (attemptedRef.current) return
    attemptedRef.current = true
    const deviceId = getDeviceId()

    let cancelled = false
    setState((prev) => ({ ...prev, connecting: true }))
    if (import.meta.env.DEV) {
      console.info('[AgentBootstrap] starting...')
      console.info('[AgentBootstrap] jwt_present=true')
    }
    ;(async () => {
      const result = await bootstrapDesktopAgent(token)
      if (cancelled) return
      const ok = Boolean(result?.ok)
      const message = result?.error || ''
      const statusCode = result?.statusCode
      if (import.meta.env.DEV) {
        console.info(`[AgentBootstrap] bootstrap_status=${statusCode ?? 'n/a'}`)
        console.info(`[AgentBootstrap] start_status=${ok ? 200 : 'fail'}`)
      }
      setState({
        connecting: false,
        connected: ok,
        localUnavailable: !ok,
        lastError: message,
        lastStatusCode: statusCode,
        result: ok ? 'success' : 'fail',
      })
      if (!ok) {
        attemptedRef.current = false
      }
    })()

    return () => {
      cancelled = true
    }
  }, [enabled, token])

  return state
}
