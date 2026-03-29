'use client'

import React from 'react'
import { adminApi } from '@/lib/api'

type Severity = 'info' | 'warning' | 'critical'

type EmployeeActionPanelProps = {
  employee: {
    employeeId: string
    name?: string
  }
  className?: string
  onLockStateChange?: (isLocked: boolean) => void
}

const baseButtonClass =
  'inline-flex items-center justify-center rounded-lg border px-3 py-2 text-xs font-medium transition-colors'

function Modal({
  children,
  onClose,
}: {
  children: React.ReactNode
  onClose: () => void
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#1a1a26] p-6 shadow-2xl shadow-black/40"
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </div>
    </div>
  )
}

export function EmployeeActionPanel({
  employee,
  className = '',
  onLockStateChange,
}: EmployeeActionPanelProps) {
  const employeeId = employee.employeeId
  const [isLocked, setIsLocked] = React.useState(false)
  const [loading, setLoading] = React.useState<null | 'lock' | 'unlock' | 'shutdown' | 'alert'>(null)
  const [statusMessage, setStatusMessage] = React.useState<{ kind: 'success' | 'error'; text: string } | null>(null)

  const [showLockReasonModal, setShowLockReasonModal] = React.useState(false)
  const [showLockCodeModal, setShowLockCodeModal] = React.useState(false)
  const [showShutdownModal, setShowShutdownModal] = React.useState(false)
  const [showAlertModal, setShowAlertModal] = React.useState(false)

  const [lockReason, setLockReason] = React.useState('')
  const [shutdownReason, setShutdownReason] = React.useState('')
  const [alertMessage, setAlertMessage] = React.useState('')
  const [alertSeverity, setAlertSeverity] = React.useState<Severity>('warning')
  const [lockCode, setLockCode] = React.useState('')
  const [copied, setCopied] = React.useState(false)

  const loadLockState = React.useCallback(async () => {
    try {
      const response = await adminApi.employeeLockStatus(employeeId)
      const nextValue = Boolean(response.isLocked)
      setIsLocked(nextValue)
      onLockStateChange?.(nextValue)
    } catch {
      setIsLocked(false)
      onLockStateChange?.(false)
    }
  }, [employeeId, onLockStateChange])

  React.useEffect(() => {
    void loadLockState()
  }, [loadLockState])

  React.useEffect(() => {
    const intervalMs = isLocked ? 5000 : 20000
    const id = window.setInterval(() => {
      void loadLockState()
    }, intervalMs)
    return () => window.clearInterval(id)
  }, [isLocked, loadLockState])

  const showStatus = (kind: 'success' | 'error', text: string) => {
    setStatusMessage({ kind, text })
    window.setTimeout(() => {
      setStatusMessage((current) => (current?.text === text ? null : current))
    }, 4000)
  }

  const handleLock = async () => {
    if (lockReason.trim().length < 5) {
      showStatus('error', 'Please provide a lock reason with at least 5 characters.')
      return
    }
    setLoading('lock')
    try {
      const response = await adminApi.adminAction('lock', employeeId, {
        reason: lockReason.trim(),
      })
      setLockCode(String(response.code || ''))
      setCopied(false)
      setShowLockReasonModal(false)
      setShowLockCodeModal(true)
      setLockReason('')
      setIsLocked(true)
      onLockStateChange?.(true)
      showStatus('success', response.message || 'Screen lock command sent.')
    } catch (error) {
      showStatus('error', error instanceof Error ? error.message : 'Failed to lock employee screen.')
    } finally {
      setLoading(null)
    }
  }

  const handleUnlock = async () => {
    setLoading('unlock')
    try {
      const response = await adminApi.adminAction('unlock', employeeId)
      setIsLocked(false)
      onLockStateChange?.(false)
      showStatus('success', response.message || 'Employee screen unlocked.')
      await loadLockState()
    } catch (error) {
      showStatus('error', error instanceof Error ? error.message : 'Failed to unlock employee screen.')
    } finally {
      setLoading(null)
    }
  }

  const handleShutdown = async () => {
    if (shutdownReason.trim().length < 5) {
      showStatus('error', 'Please provide a shutdown reason with at least 5 characters.')
      return
    }
    setLoading('shutdown')
    try {
      const response = await adminApi.adminAction('shutdown', employeeId, {
        reason: shutdownReason.trim(),
      })
      setShowShutdownModal(false)
      setShutdownReason('')
      showStatus('success', response.message || 'Shutdown initiated.')
    } catch (error) {
      showStatus('error', error instanceof Error ? error.message : 'Failed to initiate shutdown.')
    } finally {
      setLoading(null)
    }
  }

  const handleAlert = async () => {
    if (alertMessage.trim().length < 10) {
      showStatus('error', 'Alert message must be at least 10 characters long.')
      return
    }
    setLoading('alert')
    try {
      const response = await adminApi.adminAction('alert', employeeId, {
        message: alertMessage.trim(),
        severity: alertSeverity,
      })
      setShowAlertModal(false)
      setAlertMessage('')
      setAlertSeverity('warning')
      showStatus('success', response.message || `Alert delivered to ${employee.name || employeeId}.`)
    } catch (error) {
      showStatus('error', error instanceof Error ? error.message : 'Failed to deliver alert.')
    } finally {
      setLoading(null)
    }
  }

  return (
    <div
      className={`space-y-3 ${className}`}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        {!isLocked ? (
          <button
            type="button"
            className={`${baseButtonClass} border-blue-500/25 bg-blue-500/10 text-blue-300 hover:bg-blue-500/20`}
            onClick={() => setShowLockReasonModal(true)}
            disabled={loading !== null}
          >
            {loading === 'lock' ? 'Locking...' : '🔒 Lock'}
          </button>
        ) : (
          <button
            type="button"
            className={`${baseButtonClass} border-emerald-500/25 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20`}
            onClick={() => void handleUnlock()}
            disabled={loading !== null}
          >
            {loading === 'unlock' ? 'Unlocking...' : '🔓 Emergency Unlock'}
          </button>
        )}

        <button
          type="button"
          className={`${baseButtonClass} border-amber-500/25 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20`}
          onClick={() => setShowShutdownModal(true)}
          disabled={loading !== null}
        >
          {loading === 'shutdown' ? 'Sending...' : '⚡ Shutdown'}
        </button>

        <button
          type="button"
          className={`${baseButtonClass} col-span-2 border-white/10 bg-white/5 text-white/75 hover:bg-white/10 hover:text-white`}
          onClick={() => setShowAlertModal(true)}
          disabled={loading !== null}
        >
          {loading === 'alert' ? 'Sending...' : '📢 Alert'}
        </button>
      </div>

      {statusMessage ? (
        <p
          className={`text-xs ${
            statusMessage.kind === 'success' ? 'text-emerald-300' : 'text-red-300'
          }`}
        >
          {statusMessage.text}
        </p>
      ) : null}

      {showLockReasonModal ? (
        <Modal onClose={() => setShowLockReasonModal(false)}>
          <div className="text-center">
            <div className="mb-3 text-4xl">🔒</div>
            <h2 className="text-xl font-bold text-white">Lock Employee Screen</h2>
            <p className="mt-2 text-sm text-white/50">
              Add a short reason. The employee should unlock with the generated code. Use admin unlock only if the code is lost or there is a serious emergency.
            </p>
          </div>
          <textarea
            value={lockReason}
            onChange={(event) => setLockReason(event.target.value)}
            placeholder="Security investigation required"
            rows={4}
            className="mt-5 w-full rounded-xl border border-white/10 bg-[#0f0f17] px-4 py-3 text-sm text-white placeholder:text-white/25"
          />
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setShowLockReasonModal(false)}
              className="rounded-xl border border-white/10 py-3 text-sm text-white/60 transition-colors hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleLock()}
              className="rounded-xl bg-blue-600 py-3 text-sm font-medium text-white transition-colors hover:bg-blue-500"
            >
              Confirm Lock
            </button>
          </div>
        </Modal>
      ) : null}

      {showLockCodeModal ? (
        <Modal onClose={() => setShowLockCodeModal(false)}>
          <div className="text-center">
            <div className="mb-4 text-5xl">🔒</div>
            <h2 className="text-xl font-bold text-white">Admin Unlock Code Generated</h2>
            <p className="mb-6 mt-2 text-sm text-white/50">
              This code is the primary unlock path. Keep the employee on code-based unlock whenever possible. Use admin unlock only if the code is lost or the situation is urgent.
            </p>
            <div className="mb-4 rounded-xl border-2 border-blue-500/50 bg-[#0a0a0f] p-6">
              <p className="mb-2 text-xs uppercase tracking-wider text-white/40">
                Security unlock code
              </p>
              <p className="font-mono text-5xl font-bold tracking-[0.3em] text-blue-400">
                {lockCode}
              </p>
              <p className="mt-3 text-xs text-white/30">
                Lock remains active until the employee enters this code. Admin unlock is the emergency fallback.
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(lockCode)
                setCopied(true)
              }}
              className="mb-3 w-full rounded-xl bg-blue-600 py-3 font-medium text-white transition-colors hover:bg-blue-500"
            >
              {copied ? '✓ Copied to clipboard' : 'Copy Code'}
            </button>
            <button
              type="button"
              onClick={() => setShowLockCodeModal(false)}
              className="w-full rounded-xl border border-white/10 py-3 text-white/60 transition-colors hover:text-white"
            >
              Done - keep employee locked
            </button>
          </div>
        </Modal>
      ) : null}

      {showShutdownModal ? (
        <Modal onClose={() => setShowShutdownModal(false)}>
          <div className="text-center">
            <div className="mb-3 text-4xl">⚡</div>
            <h2 className="text-xl font-bold text-white">Confirm Shutdown</h2>
            <p className="mt-2 text-sm text-white/50">
              Are you sure you want to shut down {employee.name || employeeId}&apos;s computer?
            </p>
          </div>
          <textarea
            value={shutdownReason}
            onChange={(event) => setShutdownReason(event.target.value)}
            placeholder="Threat containment required"
            rows={4}
            className="mt-5 w-full rounded-xl border border-white/10 bg-[#0f0f17] px-4 py-3 text-sm text-white placeholder:text-white/25"
          />
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setShowShutdownModal(false)}
              className="rounded-xl border border-white/10 py-3 text-sm text-white/60 transition-colors hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleShutdown()}
              className="rounded-xl bg-red-600 py-3 text-sm font-medium text-white transition-colors hover:bg-red-500"
            >
              Confirm Shutdown
            </button>
          </div>
        </Modal>
      ) : null}

      {showAlertModal ? (
        <Modal onClose={() => setShowAlertModal(false)}>
          <div className="text-center">
            <div className="mb-3 text-4xl">📢</div>
            <h2 className="text-xl font-bold text-white">Send Alert</h2>
            <p className="mt-2 text-sm text-white/50">
              Deliver a message directly to {employee.name || employeeId}&apos;s screen.
            </p>
          </div>
          <textarea
            value={alertMessage}
            onChange={(event) => setAlertMessage(event.target.value)}
            placeholder="Suspicious activity detected on your account. Please contact the security team."
            rows={4}
            className="mt-5 w-full rounded-xl border border-white/10 bg-[#0f0f17] px-4 py-3 text-sm text-white placeholder:text-white/25"
          />
          <div className="mt-4 flex flex-wrap gap-2">
            {(['info', 'warning', 'critical'] as Severity[]).map((item) => {
              const classes =
                item === 'critical'
                  ? 'border-red-500/30 bg-red-500/15 text-red-300'
                  : item === 'warning'
                    ? 'border-amber-500/30 bg-amber-500/15 text-amber-300'
                    : 'border-blue-500/30 bg-blue-500/15 text-blue-300'
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => setAlertSeverity(item)}
                  className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                    alertSeverity === item ? classes : 'border-white/10 bg-white/5 text-white/50'
                  }`}
                >
                  {item.charAt(0).toUpperCase() + item.slice(1)}
                </button>
              )
            })}
          </div>
          <div className="mt-4 rounded-xl border border-white/10 bg-[#10101a] p-4">
            <p className="text-xs uppercase tracking-wider text-white/30">Preview</p>
            <p className="mt-2 text-sm text-white/90">
              {alertMessage.trim() || 'Your alert message will appear here.'}
            </p>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setShowAlertModal(false)}
              className="rounded-xl border border-white/10 py-3 text-sm text-white/60 transition-colors hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleAlert()}
              className="rounded-xl bg-emerald-600 py-3 text-sm font-medium text-white transition-colors hover:bg-emerald-500"
            >
              Send Alert
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  )
}
