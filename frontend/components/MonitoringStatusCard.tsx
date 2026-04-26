import React, { useEffect, useState } from 'react'
import { Activity, Clock3, Radio, ShieldCheck, Sparkles } from 'lucide-react'

type SystemStatus = 'Active' | 'Inactive' | 'Warning'

interface MonitoringStatusCardProps {
  systemStatus: SystemStatus
  sessionDuration: string
  isRecordingActive: boolean
  monitoredText: string
}

const dotClassByStatus: Record<SystemStatus, string> = {
  Active: 'bg-[color:var(--success)]',
  Inactive: 'bg-[color:var(--muted)]',
  Warning: 'bg-[color:var(--warning)]',
}

const LiveClock = React.memo(function LiveClock() {
  const [timeStr, setTimeStr] = useState(() =>
    new Date().toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
  )

  useEffect(() => {
    let intervalId: number | undefined

    const updateTime = () => {
      setTimeStr(
        new Date().toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        })
      )
    }

    const msUntilNextSecond = 1000 - (Date.now() % 1000)
    const alignTimeout = window.setTimeout(() => {
      updateTime()
      intervalId = window.setInterval(updateTime, 1000)
    }, msUntilNextSecond)

    return () => {
      window.clearTimeout(alignTimeout)
      if (intervalId) {
        window.clearInterval(intervalId)
      }
    }
  }, [])

  return (
    <div>
      <p className="text-xs uppercase tracking-[0.24em] text-[color:var(--muted)]">Active</p>
      <div className="mt-1 flex items-center gap-2 text-[color:var(--text)]">
        <span className="sync-pulse-icon inline-flex">
          <Radio className="h-5 w-5 text-[color:var(--success)]" />
        </span>
        <span className="text-3xl font-semibold leading-none">{timeStr}</span>
      </div>
    </div>
  )
})

export const MonitoringStatusCard = React.memo(function MonitoringStatusCard({
  systemStatus,
  sessionDuration,
  isRecordingActive,
  monitoredText,
}: MonitoringStatusCardProps) {
  return (
    <section className="glass relative overflow-hidden border-[color:var(--border)] bg-[radial-gradient(circle_at_top_left,rgba(103,58,183,0.16),transparent_28%),radial-gradient(circle_at_top_right,rgba(45,140,255,0.14),transparent_24%),linear-gradient(180deg,rgba(26,24,42,0.96),rgba(20,20,33,0.98))] p-6 md:p-7">
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(120deg,transparent,rgba(255,255,255,0.02),transparent)]" />
      <div className="relative mb-7 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-[color:var(--success)]/20 bg-[color:var(--success)]/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.22em] text-[color:var(--success)]">
            <ShieldCheck className="h-3.5 w-3.5" />
            Live Monitoring
          </div>
          <h2 className="flex items-center gap-3 text-3xl font-semibold text-[color:var(--text)] leading-none md:text-4xl">
            <Activity className="h-7 w-7 text-[color:var(--success)]" />
            Monitoring Status
          </h2>
          <p className="max-w-2xl text-base leading-7 text-[color:var(--muted)]">
            Your secure workspace is actively observing behavioral patterns and trusted device signals for this session.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full border border-[#2d8cff]/40 bg-[linear-gradient(135deg,#2d8cff,#5aa6ff)] px-4 py-2 text-sm font-semibold text-white leading-none shadow-[0_12px_32px_rgba(45,140,255,0.28)]">
            {isRecordingActive ? 'Active' : 'Standby'}
          </span>
        </div>
      </div>

      <div className="relative grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-white/8 bg-white/[0.04] p-5 backdrop-blur-sm">
          <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--muted)]">System Status</p>
          <div className="mt-2 flex items-center gap-2 text-[color:var(--text)]">
            <span className={`h-4 w-4 rounded-full ${dotClassByStatus[systemStatus]}`} />
            <span className="text-3xl font-semibold leading-none">{systemStatus}</span>
          </div>
          <p className="mt-3 text-base leading-6 text-[color:var(--muted)]">Collecting behavioral data across this session.</p>
        </div>
        <div className="rounded-2xl border border-white/8 bg-white/[0.04] p-5 backdrop-blur-sm">
          <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--muted)]">Session Duration</p>
          <div className="mt-1 flex items-center gap-2 text-[color:var(--text)]">
            <Clock3 className="h-5 w-5 text-[#2d8cff]" />
            <span className="text-3xl font-semibold leading-none">{sessionDuration}</span>
          </div>
          <p className="mt-3 text-base leading-6 text-[color:var(--muted)]">Live runtime since the current secure session began.</p>
        </div>
        <div className="rounded-2xl border border-white/8 bg-white/[0.04] p-5 backdrop-blur-sm">
          <LiveClock />
          <div className="mt-3 flex items-center gap-2 text-sm text-[color:var(--muted)]">
            <Sparkles className="h-4 w-4 text-[color:var(--success)]" />
            Synchronized with local monitoring heartbeat
          </div>
        </div>
      </div>

      <div className="relative mt-6 rounded-2xl border border-white/8 bg-[linear-gradient(180deg,rgba(255,255,255,0.04),rgba(255,255,255,0.02))] p-5 md:p-6 text-lg text-[color:var(--muted)] leading-snug">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.22em] text-[color:var(--muted)]">
          Monitoring Scope
        </p>
        <span className="font-semibold text-[color:var(--text)]">What&apos;s being monitored:</span> {monitoredText}
      </div>
    </section>
  )
})
