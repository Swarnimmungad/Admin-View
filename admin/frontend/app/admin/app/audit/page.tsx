'use client'

import React from 'react'
import { Search } from 'lucide-react'
import { AppShell } from '@/components/app-shell'
import { GlassCard } from '@/components/glass-card'
import { Button } from '@/components/ui/button'
import { adminApi } from '@/lib/api'

const PAGE_SIZE = 25

const actionBadgeClass = (action: string) => {
  const key = String(action || '').toLowerCase()
  if (key.includes('lock')) return 'bg-[rgba(239,68,68,0.1)] text-[#ef4444]'
  if (key.includes('shutdown')) return 'bg-[rgba(245,158,11,0.1)] text-[#f59e0b]'
  if (key.includes('alert')) return 'bg-[rgba(26,158,110,0.1)] text-[#1a9e6e]'
  if (key.includes('evidence')) return 'bg-[rgba(99,102,241,0.1)] text-[#818cf8]'
  if (key.includes('config')) return 'bg-[rgba(255,255,255,0.05)] text-[#aaa]'
  return 'bg-[rgba(255,255,255,0.05)] text-[#aaa]'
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
      [log.actorId, log.resourceId, log.reason, log.action]
        .some((value) => String(value || '').toLowerCase().includes(query))
    )
  }, [logs, searchQuery])

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <AppShell>
      <div className="mx-auto max-w-7xl space-y-8">
        <div>
          <h1 className="text-4xl font-bold text-foreground">Audit Trail</h1>
          <p className="mt-2 text-muted-foreground">Complete record of administrative actions and evidence access</p>
        </div>

        <GlassCard className="border border-white/10 bg-[#12121f] p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full max-w-[320px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#666]" />
              <input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search audit logs..."
                className="w-full rounded-lg border border-white/10 bg-[#1e1e32] px-10 py-2.5 text-[0.9rem] text-white outline-none placeholder:text-[#444] focus:border-[#1a9e6e]"
              />
            </div>

            <select
              value={actionFilter}
              onChange={(event) => setActionFilter(event.target.value)}
              className="min-w-[180px] cursor-pointer appearance-none rounded-lg border border-white/10 bg-[#1e1e32] px-4 py-2.5 pr-10 text-[0.875rem] text-[#cccccc] outline-none focus:border-[#1a9e6e]"
            >
              <option value="all">All Actions</option>
              <option value="lock">Lock Screen</option>
              <option value="shutdown">Shutdown</option>
              <option value="alert">Send Alert</option>
              <option value="evidence">Evidence Access</option>
              <option value="config">Config Change</option>
            </select>

            <div className="whitespace-nowrap text-[0.8rem] text-[#555]">{total} entries</div>
          </div>
        </GlassCard>

        {error ? (
          <GlassCard className="border border-[rgba(245,158,11,0.2)] bg-[rgba(245,158,11,0.08)] p-4 text-sm text-[#f59e0b]">
            ⚠️ {error}
          </GlassCard>
        ) : null}

        {loading ? <GlassCard className="p-4 text-sm text-muted-foreground">Loading audit logs...</GlassCard> : null}

        <div className="overflow-hidden rounded-xl border border-white/10 bg-[#12121f]">
          {filteredLogs.length ? (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-white/10 bg-[#1a1a2e] text-left text-[0.72rem] uppercase tracking-[0.08em] text-[#888]">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Target</th>
                    <th className="px-4 py-3">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLogs.map((log, idx) => (
                    <tr key={log._id || idx} className="border-b border-white/5 text-[0.875rem] text-[#cccccc] transition hover:bg-white/[0.03]">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[0.8rem] text-[#666]">
                        {log.at ? new Date(log.at).toLocaleString() : '-'}
                      </td>
                      <td className="px-4 py-3 font-medium text-white">{log.actorId || 'system'}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-block rounded px-2 py-1 text-[0.75rem] font-semibold ${actionBadgeClass(log.action)}`}>
                          {String(log.action || '-').replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-[0.85rem] text-[#888]">{log.resourceId || '-'}</td>
                      <td className="max-w-[300px] overflow-hidden text-ellipsis whitespace-nowrap px-4 py-3 text-[0.82rem] italic text-[#666]">
                        {log.reason || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="px-5 py-[60px] text-center">
              <div className="text-[2.5rem] opacity-40">📋</div>
              <p className="mt-4 text-base font-semibold text-[#888]">No Audit Logs Yet</p>
              <p className="mx-auto mt-2 max-w-xl text-[0.85rem] leading-6 text-[#555]">
                Admin actions will be recorded here automatically. Try locking a screen, sending an alert, or accessing
                evidence.
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            className="border-white/10 bg-[#1e1e32] px-3 py-2 text-[#888] disabled:cursor-not-allowed disabled:opacity-30"
            disabled={page === 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            ← Previous
          </Button>
          <div className="text-sm text-[#1a9e6e]">Page {page} of {totalPages}</div>
          <Button
            variant="outline"
            className="border-white/10 bg-[#1e1e32] px-3 py-2 text-[#888] disabled:cursor-not-allowed disabled:opacity-30"
            disabled={page >= totalPages}
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
          >
            Next →
          </Button>
        </div>
      </div>
    </AppShell>
  )
}
