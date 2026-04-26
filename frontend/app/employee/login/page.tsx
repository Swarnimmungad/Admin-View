'use client'

import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, Eye, EyeOff, ShieldCheck, Webcam, Monitor } from 'lucide-react'
import { employeeApi } from '@/lib/api'

const labelClass = 'mb-1.5 block text-[0.85rem] text-[#cccccc]'
const inputWrapperClass =
  'flex h-12 items-center rounded-lg border border-white/10 bg-[#1e1e32] px-3.5 transition-colors focus-within:border-[#1a9e6e]'
const inputClass =
  'h-full flex-1 border-none bg-transparent text-[0.95rem] text-white outline-none placeholder:text-[#444]'
const buttonClass =
  'mt-2 h-12 w-full rounded-lg border-none bg-[linear-gradient(135deg,#1a9e6e,#0d7a54)] text-base font-bold tracking-[0.02em] text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60'
const normalizeEmployeeApiBase = (rawBase?: string) => {
  const trimmed = (rawBase || 'http://localhost:5000').trim().replace(/\/+$/, '')
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`
}

const getDeviceId = () => {
  const stableKey = 'adminview_device_id'
  const legacyKey = 'deviceId'
  const stored =
    typeof window !== 'undefined'
      ? localStorage.getItem(stableKey) || localStorage.getItem(legacyKey)
      : null
  if (stored) return stored
  const created = `dev_${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Date.now()}`
  if (typeof window !== 'undefined') {
    localStorage.setItem(stableKey, created)
    localStorage.setItem(legacyKey, created)
  }
  return created
}

export default function EmployeeLoginPage() {
  const router = useNavigate()
  const [isLoading, setIsLoading] = useState(false)
  const [consentSubmitting, setConsentSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [pendingLogin, setPendingLogin] = useState<null | {
    token: string
    user: { name: string; employeeId: string; department: string; email: string }
  }>(null)
  const authCheckedRef = React.useRef(false)

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      const msg = sessionStorage.getItem('authMessage')
      if (msg) {
        setError(msg)
        sessionStorage.removeItem('authMessage')
      }
    }
    if (authCheckedRef.current) return
    authCheckedRef.current = true
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null
    if (!token) return

    ;(async () => {
      try {
        await employeeApi.verify()
        router('/employee/dashboard', { replace: true })
      } catch {
        localStorage.removeItem('token')
        localStorage.removeItem('employeeUser')
      }
    })()
  }, [router])

  const callPendingConsentEndpoint = async (
    token: string,
    path: string,
    options: RequestInit = {}
  ) => {
    const deviceId = getDeviceId()
    const response = await fetch(`${normalizeEmployeeApiBase(import.meta.env.VITE_EMPLOYEE_API_URL)}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Device-Id': deviceId || '',
        ...(options.headers || {}),
      },
      cache: 'no-store',
    })

    const payload = await response.json().catch(() => ({}))
    if (!response.ok) {
      throw new Error(payload?.message || `Request failed (${response.status})`)
    }
    return payload
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setIsLoading(true)
    setError('')

    try {
      const result = await employeeApi.login(email.trim().toLowerCase(), password)
      if (!result.success || !result.token) {
        throw new Error('Login failed')
      }
      setPendingLogin({
        token: result.token,
        user: result.user || { name: '', employeeId: '', department: '', email: '' },
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed')
    } finally {
      setIsLoading(false)
    }
  }

  const handleConsentDecision = async (accepted: boolean) => {
    if (!pendingLogin) return
    if (!accepted) {
      setPendingLogin(null)
      setError('Consent is required to continue into the employee portal.')
      return
    }

    setConsentSubmitting(true)
    setError('')
    try {
      await callPendingConsentEndpoint(pendingLogin.token, '/consent/enable', {
        method: 'POST',
        body: JSON.stringify({
          deviceId: getDeviceId(),
          scopes: { screenshots: true, webcam: true },
        }),
      })
      localStorage.setItem('token', pendingLogin.token)
      localStorage.setItem('employeeUser', JSON.stringify(pendingLogin.user || {}))
      localStorage.setItem('autoStartMonitoring', '1')
      localStorage.setItem('webcamConsent', '1')
      setPendingLogin(null)
      router('/employee/dashboard', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record consent')
    } finally {
      setConsentSubmitting(false)
    }
  }

  return (
    <div className="relative min-h-screen bg-[#05070b] px-4 py-12">
      <div className="fixed inset-0 bg-black/85 backdrop-blur-[8px]" />

      <Link
        to="/"
        className="absolute left-6 top-6 z-20 flex items-center gap-2 text-sm text-[#888] transition-colors hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </Link>

      <div className="relative z-10 flex min-h-[calc(100vh-6rem)] items-center justify-center">
        <div className="w-full max-w-[460px] rounded-2xl border border-white/10 bg-[#12121f] p-8 shadow-[0_24px_64px_rgba(0,0,0,0.6)]">
          <div className="mb-1 flex items-center gap-3">
            <img src="/logo.svg" alt="Admin View" className="h-8 w-8" />
            <span className="text-[1.2rem] font-bold tracking-[0.04em] text-white">
              Employee Portal
            </span>
          </div>

          <div className="mb-6 flex rounded-lg bg-[#1a1a2e] p-1">
            <button
              type="button"
              className="flex-1 rounded-md bg-[#2a2a4a] px-6 py-2 text-sm font-semibold text-white"
            >
              Login
            </button>
            <Link
              to="/employee/register"
              className="flex-1 rounded-md px-6 py-2 text-center text-sm font-semibold text-[#888] transition-colors hover:text-white"
            >
              Register
            </Link>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className={labelClass}>
                Email
              </label>
              <div className={inputWrapperClass}>
                <span className="mr-2.5 text-[0.95rem] text-[#666]">✉</span>
                <input
                  id="email"
                  type="email"
                  placeholder="Enter your email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                  required
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className={labelClass}>
                Password
              </label>
              <div className={inputWrapperClass}>
                <span className="mr-2.5 text-[0.95rem] text-[#666]">🔒</span>
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputClass}
                  required
                />
                <button
                  type="button"
                  className="border-none bg-transparent p-0 text-[#666] transition-colors hover:text-white"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {error ? <p className="text-[0.85rem] text-[#ff6b6b]">{error}</p> : null}

            <button type="submit" disabled={isLoading} className={buttonClass}>
              {isLoading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <p className="mt-5 text-center text-[0.75rem] leading-6 text-[#555]">
            By signing in, you agree to behavioral monitoring and data collection
            for security purposes. All activity is logged and monitored.
          </p>
        </div>
      </div>

      {pendingLogin ? (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 px-4 backdrop-blur-md">
          <div className="w-full max-w-2xl rounded-[28px] border border-white/10 bg-[radial-gradient(circle_at_top_left,rgba(26,158,110,0.16),transparent_28%),linear-gradient(180deg,#141827,#0f1320)] p-7 shadow-[0_28px_80px_rgba(0,0,0,0.55)]">
            <div className="mb-6 flex items-start gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#1a9e6e]/20 bg-[#1a9e6e]/10 text-[#8ee0ba]">
                <ShieldCheck className="h-7 w-7" />
              </div>
              <div>
                <h2 className="text-2xl font-semibold text-white">Consent Required Before Login</h2>
                <p className="mt-2 text-sm leading-6 text-[#a7afc8]">
                  To continue into the employee portal, you must allow both screen sharing and camera monitoring for this secure session.
                </p>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-white/8 bg-white/[0.04] p-5">
                <div className="mb-3 flex items-center gap-2 text-white">
                  <Monitor className="h-5 w-5 text-[#8f7cff]" />
                  <span className="font-semibold">Screen Share</span>
                </div>
                <p className="text-sm leading-6 text-[#a7afc8]">
                  Required to capture secure screen evidence and enable Gemini/Groq-based session intelligence.
                </p>
              </div>
              <div className="rounded-2xl border border-white/8 bg-white/[0.04] p-5">
                <div className="mb-3 flex items-center gap-2 text-white">
                  <Webcam className="h-5 w-5 text-[#2d8cff]" />
                  <span className="font-semibold">Camera Monitoring</span>
                </div>
                <p className="text-sm leading-6 text-[#a7afc8]">
                  Required to activate webcam safety signals and allow AI analysis to start for the session.
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-start gap-3 rounded-2xl border border-amber-500/20 bg-amber-500/10 p-4 text-sm text-amber-100">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
              <p className="leading-6">
                If you disagree, the login will be canceled and you will remain on this sign-in page.
              </p>
            </div>

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => void handleConsentDecision(false)}
                disabled={consentSubmitting}
                className="h-12 rounded-xl border border-white/10 bg-white/[0.03] px-5 text-sm font-semibold text-white/80 transition hover:bg-white/[0.06] disabled:opacity-60"
              >
                Disagree
              </button>
              <button
                type="button"
                onClick={() => void handleConsentDecision(true)}
                disabled={consentSubmitting}
                className="h-12 rounded-xl bg-[linear-gradient(135deg,#1a9e6e,#0d7a54)] px-5 text-sm font-semibold text-white transition hover:opacity-95 disabled:opacity-60"
              >
                {consentSubmitting ? 'Applying Consent...' : 'Agree & Continue'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
