'use client'

import React, { useState } from 'react'
import { AppShell } from '@/components/app-shell'
import { GlassCard } from '@/components/glass-card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Search, DotSquare as LogSquare } from 'lucide-react'
import { adminApi } from '@/lib/api'

export default function AuditPage() {
  const [searchQuery, setSearchQuery] = useState('')
  const [actionFilter, setActionFilter] = useState('all')
  const [logs, setLogs] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  React.useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    adminApi
      .audit()
      .then((res) => {
        if (!cancelled) setLogs(res.items || [])
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load audit logs')
          setLogs([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  let filteredLogs = logs

  if (actionFilter !== 'all') {
    filteredLogs = filteredLogs.filter((log) =>
      String(log.action || '').toLowerCase().includes(actionFilter.toLowerCase())
    )
  }

  if (searchQuery) {
    filteredLogs = filteredLogs.filter(
      (log) =>
        String(log.actorId || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(log.resourceId || '').toLowerCase().includes(searchQuery.toLowerCase())
    )
  }

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto space-y-8">
        <div>
          <h1 className="text-4xl font-bold text-foreground">Audit Trail</h1>
          <p className="text-muted-foreground mt-2">Complete record of administrative actions and evidence access</p>
        </div>

        <GlassCard className="p-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Input
              placeholder="Search by actor or target..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="bg-card/50 border-border/40 text-foreground placeholder:text-muted-foreground focus:border-primary"
              icon={<Search className="w-4 h-4" />}
            />

            <Select value={actionFilter} onValueChange={setActionFilter}>
              <SelectTrigger className="bg-card/50 border-border/40 text-foreground">
                <SelectValue placeholder="Action Type" />
              </SelectTrigger>
              <SelectContent className="bg-card border-border/40">
                <SelectItem value="all">All Actions</SelectItem>
                <SelectItem value="case">Case</SelectItem>
                <SelectItem value="evidence">Evidence</SelectItem>
                <SelectItem value="config">Config</SelectItem>
              </SelectContent>
            </Select>

            <div className="text-right flex items-center justify-end">
              <span className="text-sm text-muted-foreground">{filteredLogs.length} entries</span>
            </div>
          </div>
        </GlassCard>

        {error ? (
          <GlassCard className="p-4 border-red-500/30 bg-red-500/10 text-sm text-red-300">{error}</GlassCard>
        ) : null}
        {loading ? (
          <GlassCard className="p-4 text-sm text-muted-foreground">Loading audit logs...</GlassCard>
        ) : null}

        <GlassCard className="p-6">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border/40">
                  <th className="text-left py-4 px-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Timestamp</th>
                  <th className="text-left py-4 px-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Actor</th>
                  <th className="text-left py-4 px-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Action</th>
                  <th className="text-left py-4 px-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Target</th>
                  <th className="text-left py-4 px-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/30">
                {filteredLogs.map((log, idx) => (
                  <tr key={log._id || idx} className="hover:bg-card/40 transition-colors">
                    <td className="py-4 px-4 text-sm text-muted-foreground whitespace-nowrap">{log.at ? new Date(log.at).toLocaleString() : '-'}</td>
                    <td className="py-4 px-4 text-sm font-semibold text-foreground">{log.actorId || 'system'}</td>
                    <td className="py-4 px-4"><span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-medium bg-primary/20 text-primary border border-primary/30">{log.action || '-'}</span></td>
                    <td className="py-4 px-4 text-sm font-mono text-muted-foreground">{log.resourceId || '-'}</td>
                    <td className="py-4 px-4 text-sm text-muted-foreground">{log.reason || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {filteredLogs.length === 0 && (
            <div className="text-center py-12">
              <LogSquare className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" />
              <p className="text-muted-foreground">No audit logs found</p>
            </div>
          )}
        </GlassCard>
      </div>
    </AppShell>
  )
}
