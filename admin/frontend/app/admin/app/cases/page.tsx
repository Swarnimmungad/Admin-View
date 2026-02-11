'use client'

import React, { useState } from 'react'
import { Link } from 'react-router-dom'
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

  const totalPages = Math.ceil(filteredCases.length / itemsPerPage)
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
            Manage and investigate insider threat cases
          </p>
        </div>

        <GlassCard className="p-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Input
              placeholder="Search by case ID or employee..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                setPageNum(1)
              }}
              className="bg-card/50 border-border/40 text-foreground placeholder:text-muted-foreground focus:border-primary"
              icon={<Search className="w-4 h-4" />}
            />

            <Select
              value={severityFilter}
              onValueChange={(value) => {
                setSeverityFilter(value)
                setPageNum(1)
              }}
            >
              <SelectTrigger className="bg-card/50 border-border/40 text-foreground">
                <SelectValue placeholder="Severity" />
              </SelectTrigger>
              <SelectContent className="bg-card border-border/40">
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
              <SelectTrigger className="bg-card/50 border-border/40 text-foreground">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent className="bg-card border-border/40">
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="open">Open</SelectItem>
                <SelectItem value="investigating">Investigating</SelectItem>
                <SelectItem value="closed">Closed</SelectItem>
              </SelectContent>
            </Select>

            <div className="text-right flex items-center justify-end">
              <span className="text-sm text-muted-foreground">
                {filteredCases.length} cases
              </span>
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
              <GlassCard
                hover
                className="p-4 flex items-center justify-between group"
              >
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-1">
                    <SeverityBadge severity={caseItem.severity as any} />
                    <p className="font-semibold text-foreground text-sm">
                      {caseItem.caseId || caseItem.id}
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {caseItem.user_id || caseItem.employee || 'Unknown'} - {caseItem.department || '-'} - {caseItem.description || 'Investigation event'}
                  </p>
                </div>
                <div className="text-right ml-4">
                  <p className="text-xs text-muted-foreground">{caseItem.createdAt ? new Date(caseItem.createdAt).toLocaleString() : caseItem.time}</p>
                  <SeverityBadge status={caseItem.status as any} />
                </div>
                <ArrowRight className="w-4 h-4 ml-4 text-muted-foreground group-hover:text-primary transition-colors" />
              </GlassCard>
            </Link>
          ))}
        </div>

        {displayedCases.length === 0 && (
          <GlassCard className="p-12 text-center">
            <p className="text-muted-foreground">
              No cases found matching your filters
            </p>
          </GlassCard>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2">
            <button
              onClick={() => setPageNum(Math.max(1, pageNum - 1))}
              disabled={pageNum === 1}
              className="px-3 py-2 rounded-lg border border-border/40 text-foreground hover:bg-card/50 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
              Previous
            </button>
            <div className="flex gap-1">
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                <button
                  key={page}
                  onClick={() => setPageNum(page)}
                  className={`w-8 h-8 rounded-lg transition-all ${
                    pageNum === page
                      ? 'bg-primary text-primary-foreground'
                      : 'border border-border/40 text-foreground hover:bg-card/50'
                  }`}
                >
                  {page}
                </button>
              ))}
            </div>
            <button
              onClick={() => setPageNum(Math.min(totalPages, pageNum + 1))}
              disabled={pageNum === totalPages}
              className="px-3 py-2 rounded-lg border border-border/40 text-foreground hover:bg-card/50 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
              Next
            </button>
          </div>
        )}
      </div>
    </AppShell>
  )
}


