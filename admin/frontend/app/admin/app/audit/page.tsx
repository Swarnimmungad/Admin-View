'use client'

import React from 'react'
import { Search, Download, Copy } from 'lucide-react'
import { AppShell } from '@/components/app-shell'
import { GlassCard } from '@/components/glass-card'
import { Button } from '@/components/ui/button'
import { adminApi } from '@/lib/api'

const PAGE_SIZE = 25

function ActionBadge({ type }: { type: string }) {
  const map: Record<string, string> = {
    threat_detected: 'bg-red-500/20 text-red-400 border-red-500/30',
    workspace_access_granted: 'bg-green-500/20 text-green-400 border-green-500/30',
    workspace_access_denied: 'bg-red-500/20 text-red-400 border-red-500/30',
    ai_super_admin_decision: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
  }

  const style = map[type] || (type.startsWith('workspace_access_')
    ? 'bg-blue-500/20 text-blue-400 border-blue-500/30'
    : 'bg-blue-500/20 text-blue-400 border-blue-500/30')

  return (
    <span className={`rounded-full border px-2 py-0.5 text-xs ${style}`}>
      {type.replace(/_/g, ' ')}
    </span>
  )
}

function toCsv(rows: any[]) {
  const headers = ['timestamp', 'actor', 'type', 'target', 'reason', 'hash']
  const lines = rows.map((row) => [
    row.at || row.timestamp || row.createdAt || '',
    row.actorId || row.triggeredBy || 'system',
    row.type || row.action || '',
    row.resourceId || row.employeeId || '',
    row.reason || '',
    row.sha256Hash || row.hash || '',
  ])

  return [headers, ...lines]
    .map((line) => line.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    .join('\n')
}

export default function AuditPage() {
  const [searchQuery, setSearchQuery] = React.useState('')
  const [actionFilter, setActionFilter] = React.useState('all')
  const [logs, setLogs] = React.useState<any[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  const [page, setPage] = React.useState(1)
  const [total, setTotal] = React.useState(0)

  React.useEffect(() => {
    let cancelled = false

    const loadAuditLogs = async () => {
      setLoading(true)
      setError('')
      try {
        const response = await adminApi.audit({
          page,
          limit: PAGE_SIZE,
          action: actionFilter === 'all' ? undefined : actionFilter,
        })
        if (!cancelled) {
          setLogs(response.items || [])
          setTotal(response.total || 0)
        }
      } catch (err) {
        if (!cancelled) {
          setError('Could not load audit logs — check admin backend connection')
          setLogs([])
          setTotal(0)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void loadAuditLogs()
    return () => {
      cancelled = true
    }
  }, [actionFilter, page])

  React.useEffect(() => {
    setPage(1)
  }, [actionFilter])

  const filteredLogs = React.useMemo(() => {
    if (!searchQuery.trim()) return logs
    const query = searchQuery.toLowerCase()
    return logs.filter((log) =>
      [log.actorId, log.resourceId, log.reason, log.action, log.type, log.employeeId]
        .some((value) => String(value || '').toLowerCase().includes(query))
    )
  }, [logs, searchQuery])

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const exportCsv = React.useCallback(() => {
    const csv = toCsv(filteredLogs)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `adminview-audit-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }, [filteredLogs])

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div>
            <h1 className="text-4xl font-bold text-foreground">Audit Trail</h1>
            <p className="mt-2 text-muted-foreground">Complete record of administrative actions and evidence access</p>
          </div>
          <button
            onClick={exportCsv}
            className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/60 transition-colors hover:border-white/20 hover:text-white"
          >
            Export CSV
          </button>
        </div>

        <GlassCard className="border border-white/10 bg-[#12121f] p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full max-w-[320px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" />
              <input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search audit logs..."
                className="w-full rounded-lg border border-white/10 bg-[#1a1a26] px-10 py-2.5 text-[0.9rem] text-white outline-none placeholder:text-white/25 focus:border-blue-500"
              />
            </div>

            <select
              value={actionFilter}
              onChange={(event) => setActionFilter(event.target.value)}
              className="min-w-[180px] cursor-pointer appearance-none rounded-lg border border-white/10 bg-[#1a1a26] px-4 py-2.5 pr-10 text-[0.875rem] text-white/80 outline-none focus:border-blue-500"
            >
              <option value="all">All Actions</option>
              <option value="lock">Lock Screen</option>
              <option value="shutdown">Shutdown</option>
              <option value="alert">Send Alert</option>
              <option value="evidence">Evidence Access</option>
              <option value="config">Config Change</option>
            </select>

            <div className="whitespace-nowrap text-[0.8rem] text-white/35">{total} entries</div>
          </div>
        </GlassCard>

        {error ? (
          <GlassCard className="border border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.08)] p-4 text-sm text-[#f59e0b]">
            {error}
          </GlassCard>
        ) : null}

        {loading ? <GlassCard className="p-4 text-sm text-muted-foreground">Loading audit logs...</GlassCard> : null}

        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#12121f]">
          {filteredLogs.length ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-white/10 bg-[#1a1a2e] text-left text-[0.72rem] uppercase tracking-[0.08em] text-white/40">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Target</th>
                    <th className="px-4 py-3">Hash</th>
                    <th className="px-4 py-3">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLogs.map((log, idx) => {
                    const hash = log.sha256Hash || log.hash || ''
                    const type = String(log.type || log.action || 'activity')
                    return (
                      <tr key={log._id || idx} className="border-b border-white/5 text-[0.875rem] text-white/75 transition hover:bg-white/[0.03]">
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-[0.8rem] text-white/35">
                          {log.at ? new Date(log.at).toLocaleString() : log.timestamp ? new Date(log.timestamp).toLocaleString() : '-'}
                        </td>
                        <td className="px-4 py-3 font-medium text-white">{log.actorId || log.triggeredBy || 'system'}</td>
                        <td className="px-4 py-3">
                          <ActionBadge type={type} />
                        </td>
                        <td className="px-4 py-3 text-[0.85rem] text-white/55">{log.resourceId || log.employeeId || '-'}</td>
                        <td className="px-4 py-3">
                          {hash ? (
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs text-white/30">{hash.slice(0, 12)}...</span>
                              <button
                                onClick={() => navigator.clipboard.writeText(hash)}
                                className="text-xs text-white/20 transition-colors hover:text-white/60"
                              >
                                copy
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-white/20">—</span>
                          )}
                        </td>
                        <td className="max-w-[320px] overflow-hidden text-ellipsis whitespace-nowrap px-4 py-3 text-[0.82rem] italic text-white/35">
                          {log.reason || '-'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="px-5 py-[60px] text-center">
              <div className="text-[2.5rem] opacity-40">??</div>
              <p className="mt-4 text-base font-semibold text-white/60">No Audit Logs Yet</p>
              <p className="mx-auto mt-2 max-w-xl text-[0.85rem] leading-6 text-white/30">
                Admin actions will be recorded here automatically. Try locking a screen, sending an alert, or accessing evidence.
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            className="border-white/10 bg-[#1e1e32] px-3 py-2 text-white/70 disabled:cursor-not-allowed disabled:opacity-30"
            disabled={page === 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            ? Previous
          </Button>
          <div className="text-sm text-blue-300">Page {page} of {totalPages}</div>
          <Button
            variant="outline"
            className="border-white/10 bg-[#1e1e32] px-3 py-2 text-white/70 disabled:cursor-not-allowed disabled:opacity-30"
            disabled={page >= totalPages}
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
          >
            Next ?
          </Button>
        </div>
      </div>
    </AppShell>
  )
}
