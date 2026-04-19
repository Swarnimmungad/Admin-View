import React from 'react'
import { GlassCard } from '@/components/glass-card'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { adminApi } from '@/lib/api'
import { ChevronDown, ChevronUp, Shield } from 'lucide-react'

const dayOptions = [
  { value: 1, label: 'Mon' },
  { value: 2, label: 'Tue' },
  { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' },
  { value: 6, label: 'Sat' },
  { value: 0, label: 'Sun' },
]

function formatClock(value) {
  if (!value || !String(value).includes(':')) return value || '--:--'
  const [hoursText, minutesText] = String(value).split(':')
  const date = new Date()
  date.setHours(Number(hoursText) || 0, Number(minutesText) || 0, 0, 0)
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function formatEventTime(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString()
}

export default function GuardModePanel() {
  const [config, setConfig] = React.useState(null)
  const [events, setEvents] = React.useState([])
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const [error, setError] = React.useState('')
  const [form, setForm] = React.useState({
    officeHoursStart: '09:00',
    officeHoursEnd: '19:00',
    officeWorkDays: [1, 2, 3, 4, 5],
    managerEmail: '',
    sustainedBreachDurationSec: 90,
  })

  const applyPayload = React.useCallback((payload) => {
    if (!payload) return
    setConfig(payload)
    setEvents(Array.isArray(payload.recentEvents) ? payload.recentEvents : [])
    setForm({
      officeHoursStart: payload.officeHoursStart || '09:00',
      officeHoursEnd: payload.officeHoursEnd || '19:00',
      officeWorkDays: Array.isArray(payload.officeWorkDays) ? payload.officeWorkDays : [1, 2, 3, 4, 5],
      managerEmail: payload.managerEmail || '',
      sustainedBreachDurationSec: Math.max(90, Math.round(Number(payload.sustainedBreachDurationMs || 90000) / 1000)),
    })
  }, [])

  const loadGuardMode = React.useCallback(async () => {
    const response = await adminApi.guardModeStatus()
    const nextConfig = response?.config || null
    const nextEvents = Array.isArray(response?.recentEvents) ? response.recentEvents : []


    applyPayload({ ...nextConfig, recentEvents: nextEvents })
  }, [applyPayload])

  React.useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        await loadGuardMode()
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load AI Guard Mode')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    const id = window.setInterval(() => {
      void loadGuardMode().catch(() => {})
    }, 30000)

    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [loadGuardMode])

  const handleToggle = async (checked) => {
    setSaving(true)
    setError('')
    try {
      const response = await adminApi.toggleGuardMode(Boolean(checked))
      applyPayload({ ...(response?.config || {}), recentEvents: events })
      await loadGuardMode()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle AI Guard Mode')
    } finally {
      setSaving(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    setError('')
    try {
      const response = await adminApi.saveGuardModeConfig({
        officeHoursStart: form.officeHoursStart,
        officeHoursEnd: form.officeHoursEnd,
        officeWorkDays: form.officeWorkDays,
        managerEmail: form.managerEmail,
        sustainedBreachDurationMs: Math.max(90, Math.min(120, Number(form.sustainedBreachDurationSec || 90))) * 1000,
      })
      applyPayload({ ...(response?.config || {}), recentEvents: events })
      await loadGuardMode()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save AI Guard Mode settings')
    } finally {
      setSaving(false)
    }
  }

  const setWorkDay = (value, checked) => {
    setForm((current) => ({
      ...current,
      officeWorkDays: checked
        ? [...new Set([...current.officeWorkDays, value])].sort((a, b) => a - b)
        : current.officeWorkDays.filter((day) => day !== value),
    }))
  }

  return (
    <GlassCard className="p-6">
      <div className="relative overflow-hidden rounded-[26px] border border-white/10 bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.16),_transparent_28%),radial-gradient(circle_at_top_right,_rgba(250,204,21,0.10),_transparent_24%),linear-gradient(135deg,_rgba(19,22,35,0.98)_0%,_rgba(24,26,39,0.98)_100%)] p-5 shadow-[0_24px_50px_rgba(0,0,0,0.28)]">
        <div className="absolute inset-y-0 right-0 w-40 bg-[radial-gradient(circle,_rgba(16,185,129,0.12),_transparent_65%)] blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-5">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-400/20 bg-emerald-400/10 text-emerald-200 shadow-[0_0_30px_rgba(16,185,129,0.18)]">
                <Shield className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-[1.7rem] font-semibold tracking-tight text-white">AI Guard Mode</h2>
                  <span className={`rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] ${config?.isCurrentlyActive ? 'border-emerald-400/25 bg-emerald-500/15 text-emerald-200' : 'border-white/10 bg-white/5 text-white/50'}`}>
                    {config?.isCurrentlyActive ? 'Active' : 'Inactive'}
                  </span>
                </div>
                <p className="mt-2 text-sm leading-7 text-white/65">
                  Autonomous surveillance mode for off-hours activity, sustained threat escalation, and manager alerting.
                </p>
              </div>
            </div>

            <div className="mt-5 grid gap-3 md:grid-cols-[1.15fr_0.85fr]">
              <div className="rounded-2xl border border-white/8 bg-black/20 px-4 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-emerald-200/80">Auto Schedule</p>
                <p className="mt-2 text-sm text-white">
                  Active outside <span className="font-semibold text-emerald-200">{formatClock(form.officeHoursStart)}</span> - <span className="font-semibold text-emerald-200">{formatClock(form.officeHoursEnd)}</span>
                </p>
              </div>
              <div className="rounded-2xl border border-white/8 bg-black/20 px-4 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-cyan-200/80">Response Window</p>
                <p className="mt-2 text-sm text-white">
                  Sustained breach escalation after <span className="font-semibold text-cyan-200">{Math.max(90, Math.min(120, Number(form.sustainedBreachDurationSec || 90))) }s</span>
                </p>
              </div>
            </div>

            {config?.manualOverride ? (
              <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-amber-400/20 bg-amber-400/10 px-3.5 py-2 text-xs font-medium text-amber-200 shadow-[0_10px_30px_rgba(251,191,36,0.10)]">
                <span className="h-2 w-2 rounded-full bg-amber-300" />
                Manual override is currently controlling Guard Mode
              </div>
            ) : null}
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-4 backdrop-blur">
            <div className="mb-3 flex items-center justify-between gap-6">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/45">Mode Control</p>
                <p className="mt-1 text-sm text-white/75">Enable manual force on/off instantly</p>
              </div>
              <span className="text-sm font-medium text-white/80">AI Guard Mode</span>
            </div>
            <div className="flex items-center justify-end">
              <Switch checked={Boolean(config?.isCurrentlyActive)} onCheckedChange={handleToggle} disabled={saving || loading} />
            </div>
          </div>
        </div>
      </div>

      {error ? <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div> : null}

      <div className="mt-6 border-t border-white/10 pt-5">
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm font-medium text-white transition hover:bg-white/10"
          onClick={() => setSettingsOpen((current) => !current)}
        >
          {settingsOpen ? 'Hide Settings' : 'Show Settings'}
          {settingsOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {settingsOpen ? (
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <label className="space-y-2 text-sm text-white/70">
              <span>Office Hours Start</span>
              <Input type="time" value={form.officeHoursStart} onChange={(e) => setForm((current) => ({ ...current, officeHoursStart: e.target.value }))} className="border-white/10 bg-white/[0.03] text-white" />
            </label>
            <label className="space-y-2 text-sm text-white/70">
              <span>Office Hours End</span>
              <Input type="time" value={form.officeHoursEnd} onChange={(e) => setForm((current) => ({ ...current, officeHoursEnd: e.target.value }))} className="border-white/10 bg-white/[0.03] text-white" />
            </label>
            <label className="space-y-2 text-sm text-white/70 lg:col-span-2">
              <span>Manager Email</span>
              <Input type="email" value={form.managerEmail} onChange={(e) => setForm((current) => ({ ...current, managerEmail: e.target.value }))} className="border-white/10 bg-white/[0.03] text-white" />
            </label>
            <label className="space-y-2 text-sm text-white/70 lg:col-span-2">
              <span>Sustained Breach Duration (seconds)</span>
              <Input type="number" min={90} max={120} value={form.sustainedBreachDurationSec} onChange={(e) => setForm((current) => ({ ...current, sustainedBreachDurationSec: Number(e.target.value || 90) }))} className="border-white/10 bg-white/[0.03] text-white" />
            </label>
            <div className="space-y-3 lg:col-span-2">
              <p className="text-sm text-white/70">Work Days</p>
              <div className="flex flex-wrap gap-4">
                {dayOptions.map((day) => (
                  <label key={day.value} className="inline-flex items-center gap-2 text-sm text-white/75">
                    <Checkbox checked={form.officeWorkDays.includes(day.value)} onCheckedChange={(checked) => setWorkDay(day.value, Boolean(checked))} />
                    <span>{day.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="lg:col-span-2">
              <button type="button" onClick={handleSave} disabled={saving} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60">
                {saving ? 'Saving...' : 'Save Guard Mode Settings'}
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-6 border-t border-white/10 pt-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold uppercase tracking-[0.18em] text-white/50">Guard Mode Event Log</h3>
          <span className="text-xs text-white/35">Last 10 events</span>
        </div>
        <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#151522]">
          <table className="min-w-full text-sm text-white/80">
            <thead className="bg-white/5 text-left text-xs uppercase tracking-[0.18em] text-white/45">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Event Type</th>
                <th className="px-4 py-3">ITS Score</th>
                <th className="px-4 py-3">Shutdown Triggered</th>
                <th className="px-4 py-3">Email Sent</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={`${event._id || event.timestamp}-${event.eventType}`} className="border-t border-white/6">
                  <td className="px-4 py-3 text-white/60">{formatEventTime(event.timestamp)}</td>
                  <td className="px-4 py-3">{event.employeeName || event.employeeId || 'System'}</td>
                  <td className="px-4 py-3">{String(event.eventType || '').replace(/_/g, ' ')}</td>
                  <td className="px-4 py-3">{Number(event.itsScoreAtEvent || 0).toFixed(3)}</td>
                  <td className="px-4 py-3">{event.shutdownTriggered ? 'Yes' : 'No'}</td>
                  <td className="px-4 py-3">{event.emailSent ? 'Yes' : 'No'}</td>
                </tr>
              ))}
              {!loading && !events.length ? (
                <tr>
                  <td className="px-4 py-6 text-center text-sm text-white/40" colSpan={6}>
                    No Guard Mode events yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </GlassCard>
  )
}
