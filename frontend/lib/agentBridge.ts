import { getDeviceId } from '@/lib/api'

const AGENT_BRIDGE_PORT = Number(import.meta.env.VITE_AGENT_BRIDGE_PORT || 17777)
const normalizeEmployeeApiBase = (rawBase?: string) => {
  const trimmed = (rawBase || 'http://localhost:5000').trim().replace(/\/+$/, '')
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`
}

const EMP_API_BASE = normalizeEmployeeApiBase(import.meta.env.VITE_EMPLOYEE_API_URL)
const AGENT_BOOTSTRAP_KEY = 'agentBootstrapState'
const AGENT_START_ONCE_KEY = 'agentStartOnceState'
const AGENT_BOOTSTRAP_NEXT_ALLOWED_KEY = 'agentBootstrapNextAllowedAt'
const AGENT_CONNECT_RETRIES = Number(import.meta.env.VITE_AGENT_CONNECT_RETRIES || 5)
type BootstrapResult = { ok: boolean; statusCode?: number; error?: string }
let bootstrapResultInFlight: Promise<BootstrapResult> | null = null

const postWithTimeout = async (url: string, payload: unknown, timeoutMs = 1200) => {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    return response.ok
  } catch {
    return false
  } finally {
    clearTimeout(timeout)
  }
}

const getWithTimeout = async (url: string, timeoutMs = 1200) => {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
    })
    if (!response.ok) return null
    return response.json().catch(() => null)
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const withJitter = (delayMs: number) => delayMs + Math.floor(Math.random() * 250)

const parseRetryAfterMs = (retryAfterHeader: string | null) => {
  if (!retryAfterHeader) return null
  const asSeconds = Number(retryAfterHeader)
  if (Number.isFinite(asSeconds) && asSeconds >= 0) return Math.floor(asSeconds * 1000)
  const asDate = Date.parse(retryAfterHeader)
  if (Number.isNaN(asDate)) return null
  return Math.max(0, asDate - Date.now())
}

const callBootstrap = async (token: string, deviceId: string) => {
  const response = await fetch(`${EMP_API_BASE}/agent/bootstrap`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Device-Id': deviceId,
    },
    body: JSON.stringify({ deviceId }),
  })
  const payload = await response.json().catch(() => ({}))
  return { response, payload }
}

export const bootstrapDesktopAgent = async (token: string): Promise<BootstrapResult> => {
  if (!token || typeof window === 'undefined') return { ok: false, error: 'missing_token' }
  const nextAllowedAtRaw = sessionStorage.getItem(AGENT_BOOTSTRAP_NEXT_ALLOWED_KEY)
  if (nextAllowedAtRaw) {
    const nextAllowedAt = Number(nextAllowedAtRaw)
    if (Number.isFinite(nextAllowedAt) && Date.now() < nextAllowedAt) {
      return { ok: false, error: 'retry_after_cooldown' }
    }
  }
  if (bootstrapResultInFlight) return bootstrapResultInFlight

  bootstrapResultInFlight = (async () => {
    const deviceId = getDeviceId()
    const startedCache = sessionStorage.getItem(AGENT_START_ONCE_KEY)
    if (startedCache) {
      try {
        const parsed = JSON.parse(startedCache)
        if (parsed?.deviceId === deviceId && parsed?.started === true) {
          return { ok: true, statusCode: 200 }
        }
      } catch {
        // Ignore malformed cache
      }
    }

    let bootstrapPayload: any = null
    let delayMs = 500
    for (let attempt = 1; attempt <= AGENT_CONNECT_RETRIES; attempt += 1) {
      try {
        const { response, payload } = await callBootstrap(token, deviceId)
        if (response.ok) {
          bootstrapPayload = payload
          if (import.meta.env.DEV) {
            console.info(`[AgentBootstrap] consent=${String(Boolean(payload?.device_policy?.consentEnabled ?? true))}`)
          }
          break
        }

        if (response.status === 429) {
          const retryAfter = parseRetryAfterMs(response.headers.get('Retry-After'))
          const waitMs = retryAfter ?? withJitter(delayMs)
          sessionStorage.setItem(
            AGENT_BOOTSTRAP_NEXT_ALLOWED_KEY,
            String(Date.now() + waitMs)
          )
          console.warn(
            JSON.stringify({
              level: 'warn',
              service: 'employee-frontend',
              event: 'agent_bootstrap_rate_limited',
              attempt,
              waitMs,
            })
          )
          await sleep(waitMs)
          delayMs = Math.min(10000, delayMs * 2)
          continue
        }

        if (response.status === 401 || response.status === 403) {
          console.warn(
            JSON.stringify({
              level: 'warn',
              service: 'employee-frontend',
              event: 'agent_bootstrap_auth_rejected',
              status: response.status,
            })
          )
          return { ok: false, statusCode: response.status, error: 'auth_rejected' }
        }

        if (attempt === AGENT_CONNECT_RETRIES) {
          return {
            ok: false,
            statusCode: response.status,
            error: payload?.code || payload?.message || 'bootstrap_http_error',
          }
        }
        await sleep(withJitter(delayMs))
        delayMs = Math.min(10000, delayMs * 2)
      } catch {
        if (attempt === AGENT_CONNECT_RETRIES) {
          return { ok: false, error: 'bootstrap_network_error' }
        }
        await sleep(withJitter(delayMs))
        delayMs = Math.min(10000, delayMs * 2)
      }
    }

    if (!bootstrapPayload?.agent_token) {
      console.warn(
        JSON.stringify({
          level: 'warn',
          service: 'employee-frontend',
          event: 'agent_bootstrap_failed',
        })
      )
      return { ok: false, error: 'bootstrap_failed' }
    }

    const startBody = {
      agent_token: bootstrapPayload.agent_token,
      agent_refresh_token: bootstrapPayload.agent_refresh_token || '',
      expires_in_sec: bootstrapPayload.expires_in_sec,
      employeeId: bootstrapPayload.employeeId,
      deviceId,
    }

    let started = false
    for (let attempt = 0; attempt < 3; attempt += 1) {
      started = await postWithTimeout(
        `http://127.0.0.1:${AGENT_BRIDGE_PORT}/start`,
        startBody,
        1500 + attempt * 500
      )
      if (started) break
      await sleep(350)
    }

    const expiresAt = Date.now() + bootstrapPayload.expires_in_sec * 1000
    sessionStorage.removeItem(AGENT_BOOTSTRAP_NEXT_ALLOWED_KEY)
    localStorage.setItem(
      AGENT_BOOTSTRAP_KEY,
      JSON.stringify({
        expiresAt,
        employeeId: bootstrapPayload.employeeId,
        deviceId,
      })
    )

    if (started) {
      sessionStorage.setItem(
        AGENT_START_ONCE_KEY,
        JSON.stringify({
          started: true,
          deviceId,
          ts: Date.now(),
        })
      )
      return { ok: true, statusCode: 200 }
    }

    console.warn(
      JSON.stringify({
        level: 'warn',
        service: 'employee-frontend',
        event: 'agent_local_start_unreachable',
      })
    )
    return { ok: false, error: 'agent_not_running' }
  })()

  try {
    return await bootstrapResultInFlight
  } finally {
    bootstrapResultInFlight = null
  }
}

export const getDesktopAgentStatus = async () => {
  if (typeof window === 'undefined') return null
  return getWithTimeout(`http://127.0.0.1:${AGENT_BRIDGE_PORT}/status`, 1200)
}

export const stopDesktopAgent = async () => {
  if (typeof window === 'undefined') return false
  const ok = await postWithTimeout(`http://127.0.0.1:${AGENT_BRIDGE_PORT}/stop`, {})
  localStorage.removeItem(AGENT_BOOTSTRAP_KEY)
  sessionStorage.removeItem(AGENT_START_ONCE_KEY)
  sessionStorage.removeItem(AGENT_BOOTSTRAP_NEXT_ALLOWED_KEY)
  return ok
}
