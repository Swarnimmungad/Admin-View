'use client'

import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '@/components/app-shell'
import { GlassCard } from '@/components/glass-card'
import { Input } from '@/components/ui/input'
import { Search, TrendingUp } from 'lucide-react'
import { adminApi } from '@/lib/api'

export default function DepartmentsPage() {
  const [searchQuery, setSearchQuery] = useState('')
  const [departments, setDepartments] = useState<Array<any>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  React.useEffect(() => {
    let cancelled = false
    adminApi
      .departments()
      .then((res) => {
        if (!cancelled) setDepartments(res.departments || [])
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load departments')
          setDepartments([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const filteredDepts = React.useMemo(
    () =>
      departments.filter((dept) =>
        dept.name.toLowerCase().includes(searchQuery.toLowerCase())
      ),
    [departments, searchQuery]
  )

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Header */}
        <div>
          <h1 className="text-4xl font-bold text-foreground">Departments</h1>
          <p className="text-muted-foreground mt-2">
            Monitor risk scores and incidents by department
          </p>
        </div>

        {/* Search */}
        <div className="max-w-md">
          <Input
            placeholder="Search departments..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="bg-card/50 border-border/40 text-foreground placeholder:text-muted-foreground focus:border-primary"
            icon={<Search className="w-4 h-4" />}
          />
        </div>

        {error ? (
          <GlassCard className="p-4 border-red-500/30 bg-red-500/10 text-sm text-red-300">{error}</GlassCard>
        ) : null}

        {/* Department Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredDepts.map((dept) => (
            <Link key={dept.name} to={`/admin/app/departments/${encodeURIComponent(dept.name)}`}>
              <GlassCard hover glow className="p-6 h-full cursor-pointer">
                <div className="flex items-start justify-between mb-4">
                  <h3 className="text-xl font-bold text-foreground">
                    {dept.name}
                  </h3>
                  {(dept.avgThreatScore || 0) > 0.6 && (
                    <TrendingUp className="w-5 h-5 text-red-400" />
                  )}
                </div>

                <div className="space-y-4">
                  {/* Risk Score */}
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground mb-2 uppercase tracking-widest">
                      Risk Score
                    </p>
                    <div className="flex items-baseline gap-2">
                      <span className="text-3xl font-bold text-primary">
                        {Math.round((dept.avgThreatScore || 0) * 100)}
                      </span>
                      <span className="text-muted-foreground">/ 100</span>
                    </div>
                    <div className="mt-2 h-2 rounded-full bg-card/50 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-primary to-purple-600"
                        style={{ width: `${Math.round((dept.avgThreatScore || 0) * 100)}%` }}
                      />
                    </div>
                  </div>

                  {/* Metrics */}
                  <div className="grid grid-cols-2 gap-4 pt-4 border-t border-border/40">
                    <div>
                      <p className="text-xs text-muted-foreground mb-1">Alerts</p>
                      <p className="text-2xl font-bold text-foreground">
                        {dept.activeAlerts}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground mb-1">Cases</p>
                      <p className="text-2xl font-bold text-foreground">
                        {dept.employees}
                      </p>
                    </div>
                  </div>
                </div>
              </GlassCard>
            </Link>
          ))}
        </div>

        {!loading && filteredDepts.length === 0 && (
          <GlassCard className="p-12 text-center">
            <p className="text-muted-foreground">
              {`No departments found matching "${searchQuery}"`}
            </p>
          </GlassCard>
        )}
      </div>
    </AppShell>
  )
}


