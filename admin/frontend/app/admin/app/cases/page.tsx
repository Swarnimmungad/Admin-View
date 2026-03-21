'use client'

import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AppShell } from '@/components/app-shell'
import { GlassCard } from '@/components/glass-card'
import { SeverityBadge } from '@/components/severity-badge'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Search, ArrowRight } from 'lucide-react'
import { adminApi } from '@/lib/api'

export default function CasesPage() {
  const router = useNavigate()
  const [searchQuery, setSearchQuery] = useState('')
  const [severityFilter, setSeverityFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [pageNum, setPageNum] = useState(1)
  const [allCases, setAllCases] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const itemsPerPage = 10

  React.useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    adminApi
      .cases({})
      .then((res) => {
        if (!cancelled) setAllCases(res.items || [])
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load cases')
          setAllCases([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  let filteredCases = allCases

  if (severityFilter !== 'all') {
    filteredCases = filteredCases.filter((c) => c.severity === severityFilter)
  }

  if (statusFilter !== 'all') {
    filteredCases = filteredCases.filter((c) => c.status === statusFilter)
  }

  if (searchQuery) {
    filteredCases = filteredCases.filter(
      (c) =>
        String(c.caseId || c.id || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        String(c.user_id || c.employee || '').toLowerCase().includes(searchQuery.toLowerCase())
    )
  }

  const totalPages = Math.max(1, Math.ceil(filteredCases.length / itemsPerPage))
  const displayedCases = filteredCases.slice(
    (pageNum - 1) * itemsPerPage,
    pageNum * itemsPerPage
  )

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto space-y-8">
        <div>
          <h1 className="text-4xl font-bold text-foreground">Cases</h1>
          <p className="text-muted-foreground mt-2">
            Confirmed investigations and response workflows
          </p>
        </div>

        <GlassCard className="p-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <Input
              placeholder="Search by case ID or employee..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                setPageNum(1)
              }}
              className="border-white/10 bg-white/[0.03] text-white placeholder:text-white/45 focus:border-blue-500"
              icon={<Search className="w-4 h-4" />}
            />

            <Select
              value={severityFilter}
              onValueChange={(value) => {
                setSeverityFilter(value)
                setPageNum(1)
              }}
            >
              <SelectTrigger className="border-white/10 bg-[#1a1a26] text-white focus:border-blue-500">
                <SelectValue placeholder="Severity" />
              </SelectTrigger>
              <SelectContent className="border-white/10 bg-[#1a1a26] text-white">
                <SelectItem value="all">All Severities</SelectItem>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="critical">Critical</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={statusFilter}
              onValueChange={(value) => {
                setStatusFilter(value)
                setPageNum(1)
              }}
            >
              <SelectTrigger className="border-white/10 bg-[#1a1a26] text-white focus:border-blue-500">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent className="border-white/10 bg-[#1a1a26] text-white">
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="open">Open</SelectItem>
                <SelectItem value="investigating">Investigating</SelectItem>
                <SelectItem value="closed">Closed</SelectItem>
              </SelectContent>
            </Select>

            <div className="flex items-center justify-end text-sm text-white/45">
              {filteredCases.length} cases
            </div>
          </div>
        </GlassCard>

        {error ? (
          <GlassCard className="p-4 border-red-500/30 bg-red-500/10 text-sm text-red-300">{error}</GlassCard>
        ) : null}
        {loading ? (
          <GlassCard className="p-4 text-sm text-muted-foreground">Loading cases...</GlassCard>
        ) : null}

        <div className="space-y-3">
          {displayedCases.map((caseItem) => (
            <Link key={caseItem.caseId || caseItem.id} to={`/admin/app/cases/${caseItem.caseId || caseItem.id}`}>
              <GlassCard hover className="p-4 flex items-center justify-between group">
                <div className="flex-1">
                  <div className="mb-1 flex items-center gap-3">
                    <SeverityBadge severity={caseItem.severity as any} />
                    <p className="text-sm font-semibold text-foreground">
                      {caseItem.caseId || caseItem.id}
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {caseItem.user_id || caseItem.employee || 'Unknown'} - {caseItem.department || '-'} - {caseItem.description || 'Investigation event'}
                  </p>
                </div>
                <div className="ml-4 text-right">
                  <p className="text-xs text-muted-foreground">{caseItem.createdAt ? new Date(caseItem.createdAt).toLocaleString() : caseItem.time}</p>
                  <SeverityBadge status={caseItem.status as any} />
                </div>
                <ArrowRight className="ml-4 h-4 w-4 text-muted-foreground transition-colors group-hover:text-primary" />
              </GlassCard>
            </Link>
          ))}
        </div>

        {!loading && displayedCases.length === 0 && (
          <GlassCard className="py-20 text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-blue-500/20 bg-blue-500/10 text-3xl">
              ???
            </div>
            <h3 className="mb-2 text-lg font-semibold text-white">No cases yet</h3>
            <p className="mx-auto max-w-sm text-sm text-white/40">
              Cases are created when a threat breach is confirmed. Monitor the dashboard for high-risk employees and create cases directly from threat alerts.
            </p>
            <button
              onClick={() => router('/admin/app/dashboard')}
              className="btn-primary mt-6 rounded-lg bg-blue-600 px-4 py-2 text-sm text-white transition-colors hover:bg-blue-500"
            >
              Go to Dashboard
            </button>
          </GlassCard>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2">
            <button
              onClick={() => setPageNum(Math.max(1, pageNum - 1))}
              disabled={pageNum === 1}
              className="rounded-lg border border-white/10 px-3 py-2 text-white/70 transition-all hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Previous
            </button>
            <div className="flex gap-1">
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                <button
                  key={page}
                  onClick={() => setPageNum(page)}
                  className={`h-8 w-8 rounded-lg transition-all ${
                    pageNum === page
                      ? 'bg-blue-600 text-white'
                      : 'border border-white/10 text-white/70 hover:bg-white/5'
                  }`}
                >
                  {page}
                </button>
              ))}
            </div>
            <button
              onClick={() => setPageNum(Math.min(totalPages, pageNum + 1))}
              disabled={pageNum === totalPages}
              className="rounded-lg border border-white/10 px-3 py-2 text-white/70 transition-all hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next
            </button>
          </div>
        )}
      </div>
    </AppShell>
  )
}
