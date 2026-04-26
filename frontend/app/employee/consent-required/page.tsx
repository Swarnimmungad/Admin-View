'use client'

import React from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertCircle, Shield, X } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { employeeApi } from '@/lib/api'
import { useEmployeeGate } from '@/hooks/useEmployeeGate'

export default function ConsentRequiredPage() {
  const router = useNavigate()
  const gate = useEmployeeGate()
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')
  const [webcamConsent, setWebcamConsent] = React.useState(false)
  const navigatingRef = React.useRef(false)
  const enablingRef = React.useRef(false)

  React.useEffect(() => {
    if (gate.state === 'loading') return
    if (gate.state === 'unauthenticated') {
      if (!navigatingRef.current) {
        navigatingRef.current = true
        router('/employee/login', { replace: true })
      }
      return
    }
    if (gate.state === 'consented_ready') {
      if (!navigatingRef.current) {
        navigatingRef.current = true
        router('/employee/dashboard', { replace: true })
      }
    }
  }, [gate.state, router])

  const handleEnable = async () => {
    if (enablingRef.current) return
    enablingRef.current = true
    setLoading(true)
    setError('')
    try {
      await employeeApi.enableConsent(undefined, { screenshots: true, webcam: webcamConsent })
      if (typeof window !== 'undefined') {
        localStorage.setItem('autoStartMonitoring', '1')
        localStorage.setItem('webcamConsent', webcamConsent ? '1' : '0')
      }
      if (!navigatingRef.current) {
        navigatingRef.current = true
        router('/employee/dashboard', { replace: true })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enable consent')
      enablingRef.current = false
    } finally {
      setLoading(false)
    }
  }

  const handleClose = () => {
    if (navigatingRef.current) return
    localStorage.removeItem('token')
    localStorage.removeItem('employeeUser')
    navigatingRef.current = true
    router('/employee/login', { replace: true })
  }

  return (
    <div className="min-h-screen bg-gradient-cyber flex items-center justify-center px-4">
      <Card className="glass w-full max-w-lg border-[color:var(--border)]">
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle className="text-[color:var(--text)] flex items-center gap-2">
              <Shield className="w-5 h-5 text-[color:var(--accent)]" />
              Consent Required
            </CardTitle>
            <p className="text-sm text-[color:var(--muted)] mt-2">
              Screen evidence capture is disabled. Enable consent to continue into the employee portal.
            </p>
            {gate.policyVersion ? (
              <p className="text-xs text-[color:var(--muted)] mt-1">Policy version: {gate.policyVersion}</p>
            ) : null}
          </div>
          <Button variant="ghost" size="icon" onClick={handleClose} aria-label="Close">
            <X className="w-4 h-4" />
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg bg-[color:var(--card)] p-4 text-sm text-[color:var(--text)]">
            Consent enables monitoring, screen-share capture, and webcam safety signals for threat analysis. Raw captures are deleted after processing and only redacted evidence is retained.
          </div>
          <label className="flex items-start gap-2 rounded-lg border border-[color:var(--border)]/80 bg-[color:var(--card)] p-3 text-sm text-[color:var(--text)]">
            <input
              type="checkbox"
              checked={webcamConsent}
              onChange={(e) => setWebcamConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-[color:var(--border)] bg-transparent accent-[color:var(--accent)]"
            />
            <span>Enable optional webcam safety signals (phone/person counts, metadata only).</span>
          </label>
          {error ? (
            <div className="flex items-center gap-2 rounded-lg border border-[color:var(--danger)]/40 bg-[color:var(--danger)]/10 p-3 text-sm text-[color:var(--danger)]">
              <AlertCircle className="w-4 h-4" />
              {error}
            </div>
          ) : null}
          <div className="flex gap-3">
            <Button onClick={handleEnable} disabled={loading} className="flex-1">
              {loading ? 'Enabling...' : 'Enable Consent'}
            </Button>
            <Button onClick={handleClose} variant="outline" className="border-[color:var(--border)] text-[color:var(--text)] bg-transparent">
              Close
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}


