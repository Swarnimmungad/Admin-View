'use client'

import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '@/components/app-shell'
import { GlassCard } from '@/components/glass-card'
import { Input } from '@/components/ui/input'
import { Search, Building2 } from 'lucide-react'
import { adminApi } from '@/lib/api'

function getEmployeeScore(employee: any) {
  return Number(
    employee?.itsScore?.current ?? employee?.currentITSScore ?? employee?.its_score ?? 0
  )
}

export default function DepartmentsPage() {
  const navigate = useNavigate()
  const [searchQuery, setSearchQuery] = useState('')
  const [departments, setDepartments] = useState<Array<any>>([])
  const [selectedDepartment, setSelectedDepartment] = useState<any | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  React.useEffect(() => {
    let cancelled = false
    adminApi
      .employees({ limit: 200 })
      .then((res) => {
        if (cancelled) return
        const employees = res.employees || res.items || []
        const hasDepartment = employees.some((employee: any) => Boolean(employee?.department))
        const groups = new Map<string, any[]>()

        employees.forEach((employee: any) => {
          const fallbackGroup = employee?.workspaceName || employee?.workspace?.name || 'Current Workspace'
          const groupName = hasDepartment
            ? employee?.department || fallbackGroup || 'Unassigned'
            : 'All Employees'
          const current = groups.get(groupName) || []
          current.push(employee)
          groups.set(groupName, current)
        })

        const nextDepartments = Array.from(groups.entries()).map(([name, groupEmployees]) => {
          const breachCount = groupEmployees.filter((employee) => getEmployeeScore(employee) >= 0.7).length
          const elevatedCount = groupEmployees.filter((employee) => {
            const score = getEmployeeScore(employee)
            return score >= 0.3 && score < 0.7
          }).length
          const safeCount = Math.max(groupEmployees.length - breachCount - elevatedCount, 0)
          const avgScore = groupEmployees.length
            ? groupEmployees.reduce((sum, employee) => sum + getEmployeeScore(employee), 0) / groupEmployees.length
            : 0

          return {
            name,
            subtitle: hasDepartment
              ? groupEmployees[0]?.workspaceName || groupEmployees[0]?.workspace?.name || 'Workspace'
              : groupEmployees[0]?.workspaceName || groupEmployees[0]?.workspace?.name || 'Current Workspace',
            employees: groupEmployees,
            breachCount,
            elevatedCount,
            safeCount,
            breachPct: groupEmployees.length ? (breachCount / groupEmployees.length) * 100 : 0,
            elevatedPct: groupEmployees.length ? (elevatedCount / groupEmployees.length) * 100 : 0,
            safePct: groupEmployees.length ? (safeCount / groupEmployees.length) * 100 : 0,
            avgScore,
          }
        })

        setDepartments(nextDepartments.sort((a, b) => b.avgScore - a.avgScore))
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
        <div>
          <h1 className="text-4xl font-bold text-foreground">Departments</h1>
          <p className="text-muted-foreground mt-2">
            Grouped by the employee data already flowing through AdminView
          </p>
        </div>

        <div className="max-w-md">
          <Input
            placeholder="Search departments..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="border-white/10 bg-white/[0.03] text-white placeholder:text-white/45 focus:border-blue-500"
            icon={<Search className="w-4 h-4" />}
          />
        </div>

        {error ? (
          <GlassCard className="p-4 border-red-500/30 bg-red-500/10 text-sm text-red-300">{error}</GlassCard>
        ) : null}

        {loading ? (
          <GlassCard className="p-8 text-sm text-white/50">Loading employee groups...</GlassCard>
        ) : null}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredDepts.map((dept) => (
            <div
              key={dept.name}
              className="cursor-pointer bg-[#1a1a26] border border-white/8 rounded-xl p-5 hover:border-white/15 transition-all hover:shadow-lg hover:shadow-blue-500/5"
              onClick={() => setSelectedDepartment(dept)}
            >
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold text-white">{dept.name}</h3>
                  <p className="mt-1 text-xs text-white/35">{dept.subtitle}</p>
                </div>
                <span className="rounded-full bg-white/5 px-2 py-1 text-xs text-white/40">
                  {dept.employees.length} employees
                </span>
              </div>

              <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-white/5">
                <div className="flex h-full">
                  <div className="h-full bg-red-500" style={{ width: `${dept.breachPct}%` }} />
                  <div className="h-full bg-amber-500" style={{ width: `${dept.elevatedPct}%` }} />
                  <div className="h-full bg-green-500" style={{ width: `${dept.safePct}%` }} />
                </div>
              </div>

              <div className="flex gap-4 text-xs">
                <span className="text-red-400">{dept.breachCount} breach</span>
                <span className="text-amber-400">{dept.elevatedCount} elevated</span>
                <span className="text-green-400">{dept.safeCount} safe</span>
              </div>

              <div className="mt-3 border-t border-white/5 pt-3">
                <span className="text-xs text-white/40">Avg ITS Score</span>
                <span className="ml-2 text-sm font-medium text-white">{dept.avgScore.toFixed(3)}</span>
              </div>
            </div>
          ))}
        </div>

        {!loading && filteredDepts.length === 0 && (
          <GlassCard className="p-12 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-white/40">
              <Building2 className="h-6 w-6" />
            </div>
            <p className="text-white/70">No departments found</p>
            <p className="mt-2 text-sm text-white/35">Try a different search term.</p>
          </GlassCard>
        )}

        {selectedDepartment ? (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-sm"
            onClick={() => setSelectedDepartment(null)}
          >
            <div
              className="w-full max-w-3xl rounded-2xl border border-white/10 bg-[#11111a] p-6 shadow-2xl shadow-black/40"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-semibold text-white">{selectedDepartment.name}</h2>
                  <p className="mt-1 text-sm text-white/40">
                    {selectedDepartment.subtitle} • {selectedDepartment.employees.length} employees
                  </p>
                </div>
                <button
                  type="button"
                  className="rounded-lg border border-white/10 px-3 py-2 text-sm text-white/55 transition-colors hover:text-white"
                  onClick={() => setSelectedDepartment(null)}
                >
                  Close
                </button>
              </div>

              <div className="mt-6 overflow-hidden rounded-xl border border-white/8">
                <div className="grid grid-cols-[1.5fr_1fr_1fr] bg-white/[0.04] px-4 py-3 text-[11px] uppercase tracking-[0.08em] text-white/40">
                  <span>Employee</span>
                  <span>Employee ID</span>
                  <span>ITS Score</span>
                </div>
                <div className="max-h-[420px] overflow-y-auto">
                  {selectedDepartment.employees.map((employee: any, index: number) => {
                    const score = getEmployeeScore(employee)
                    const badgeClass =
                      score >= 0.7
                        ? 'border-red-500/30 bg-red-500/20 text-red-300'
                        : score >= 0.3
                          ? 'border-amber-500/30 bg-amber-500/20 text-amber-300'
                          : 'border-green-500/30 bg-green-500/20 text-green-300'
                    return (
                      <div
                        key={employee.employeeId}
                        className={`grid grid-cols-[1.5fr_1fr_1fr] items-center px-4 py-3 text-sm cursor-pointer transition-colors hover:bg-white/[0.06] ${
                          index % 2 === 0 ? 'bg-[#161622]' : 'bg-[#12121a]'
                        }`}
                        onClick={() => {
                          if (!employee?.employeeId) return
                          setSelectedDepartment(null)
                          navigate(`/admin/app/employees/${encodeURIComponent(employee.employeeId)}`)
                        }}
                      >
                        <div>
                          <p className="font-medium text-white">{employee.name || 'Unknown Employee'}</p>
                          <p className="mt-1 text-xs text-white/35">{employee.email || selectedDepartment.subtitle}</p>
                        </div>
                        <p className="font-mono text-white/75">{employee.employeeId}</p>
                        <div>
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${badgeClass}`}>
                            {score.toFixed(3)}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  )
}
