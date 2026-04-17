import React from 'react'
import { adminApi } from '@/lib/api'

function patternTone(pattern) {
  const key = String(pattern || '').toUpperCase()
  if (key.includes('EXFIL')) return 'border-red-500/30 bg-red-500/12 text-red-200'
  if (key.includes('COVERUP')) return 'border-amber-500/30 bg-amber-500/12 text-amber-200'
  if (key.includes('AFTER_HOURS')) return 'border-violet-500/30 bg-violet-500/12 text-violet-200'
  if (key.includes('DISTRACTION')) return 'border-fuchsia-500/30 bg-fuchsia-500/12 text-fuchsia-200'
  return 'border-blue-500/30 bg-blue-500/12 text-blue-200'
}

export default function CollusionAlertsFeed({ alerts = [], onResolved }) {
  const [resolvingId, setResolvingId] = React.useState('')
  const [expandedId, setExpandedId] = React.useState('')

  const resolveAlert = async (alertId) => {
    try {
      setResolvingId(alertId)
      await adminApi.resolveCollusionAlert(alertId)
      onResolved?.(alertId)
    } finally {
      setResolvingId('')
    }
  }

  return (
    <div className="rounded-[28px] border border-white/10 bg-[linear-gradient(145deg,rgba(20,24,38,0.96),rgba(18,20,34,0.92))] p-6 shadow-[0_20px_80px_rgba(6,8,18,0.35)]">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.32em] text-amber-300/55">Recent Alerts</p>
          <h2 className="mt-2 text-2xl font-semibold text-white">Collusion Alerts Feed</h2>
          <p className="mt-2 text-sm text-white/45">The latest coordinated-threat incidents, narratives, and investigation state.</p>
        </div>
        <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-white/60">{alerts.length} alerts</span>
      </div>

      {!alerts.length ? (
        <div className="rounded-3xl border border-white/10 bg-white/[0.02] px-6 py-10 text-center text-sm text-white/45">
          No collusion alerts yet. We’ll show coordinated-threat narratives here once the graph identifies a high-risk group.
        </div>
      ) : null}

      <div className="max-h-[560px] space-y-4 overflow-y-auto pr-1">
        {alerts.map((alert) => {
          const expanded = expandedId === alert.alertId
          const progressWidth = `${Math.max(8, Math.min(100, Number(alert.groupCollusionScore || 0) * 100))}%`
          return (
            <div key={alert.alertId} className="rounded-3xl border border-white/10 bg-white/[0.035] p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full border px-3 py-1 text-xs font-medium ${patternTone(alert.dominantPattern)}`}>
                      {String(alert.dominantPattern || 'TEMPORAL_ALIGNMENT').replace(/_/g, ' ')}
                    </span>
                    <span className="text-xs uppercase tracking-[0.18em] text-white/35">
                      {new Date(alert.timestamp).toLocaleString()}
                    </span>
                    {!alert.resolvedByAdmin ? (
                      <span className="rounded-full border border-red-500/25 bg-red-500/12 px-2.5 py-0.5 text-[11px] font-medium text-red-200">
                        Active
                      </span>
                    ) : (
                      <span className="rounded-full border border-emerald-500/25 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200">
                        Resolved
                      </span>
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(alert.employeeNames || []).map((name, index) => (
                      <span key={`${alert.alertId}-${index}`} className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-sm text-white/75">
                        {name}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="min-w-[220px] rounded-2xl border border-white/10 bg-slate-950/30 px-4 py-3">
                  <p className="text-[11px] uppercase tracking-[0.2em] text-white/35">Group Collusion Score</p>
                  <p className="mt-1 text-2xl font-semibold text-white">{(Number(alert.groupCollusionScore || 0) * 100).toFixed(0)}%</p>
                  <div className="mt-3 h-2 rounded-full bg-white/10">
                    <div className="h-2 rounded-full bg-[linear-gradient(90deg,#f97316,#ef4444)]" style={{ width: progressWidth }} />
                  </div>
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-white/10 bg-slate-950/25 px-4 py-3 text-sm text-white/70">
                {expanded ? alert.groqNarrative : `${String(alert.groqNarrative || 'No narrative available yet.').slice(0, 220)}${String(alert.groqNarrative || '').length > 220 ? '…' : ''}`}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? '' : alert.alertId)}
                  className="rounded-full border border-white/10 bg-white/[0.04] px-4 py-2 text-sm text-white/70 transition hover:bg-white/[0.08] hover:text-white"
                >
                  {expanded ? 'Hide Narrative' : 'Expand Narrative'}
                </button>

                {!alert.resolvedByAdmin ? (
                  <button
                    type="button"
                    onClick={() => void resolveAlert(alert.alertId)}
                    disabled={resolvingId === alert.alertId}
                    className="rounded-full border border-emerald-500/30 bg-emerald-500/12 px-4 py-2 text-sm font-medium text-emerald-200 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {resolvingId === alert.alertId ? 'Resolving…' : 'Mark Resolved'}
                  </button>
                ) : (
                  <span className="text-sm text-white/45">Resolved {alert.resolvedAt ? new Date(alert.resolvedAt).toLocaleString() : ''}</span>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

