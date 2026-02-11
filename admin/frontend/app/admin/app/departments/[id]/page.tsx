'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { AppShell } from '@/components/app-shell'
import { GlassCard } from '@/components/glass-card'
import { SeverityBadge } from '@/components/severity-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import { ArrowLeft, AlertTriangle } from 'lucide-react'
import { adminApi } from '@/lib/api'
import { EmployeeSummaryCard } from '@/components/employee-summary-card'

export default function DepartmentDetailPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const id = params?.id
  const [department, setDepartment] = React.useState<any | null>(null)
  const [departmentCases, setDepartmentCases] = React.useState<any[]>([])
  const [departmentEmployees, setDepartmentEmployees] = React.useState<any[]>([])
  const [chartData, setChartData] = React.useState<any[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  const [employeeSearch, setEmployeeSearch] = React.useState('')

  React.useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    Promise.all([
      adminApi.departments(),
      adminApi.cases({}),
      adminApi.chartData('daily', 7),
      adminApi.employees({ limit: 200 }),
    ])
      .then(([dRes, cRes, tRes, eRes]) => {
        if (cancelled) return
        const found = (dRes.departments || []).find(
          (d) => encodeURIComponent(d.name) === id || d.name === decodeURIComponent(id || '')
        )
        setDepartment(found || null)
        setDepartmentCases((cRes.items || []).filter((c) => c.department === found?.name))
        setDepartmentEmployees((eRes.employees || []).filter((e) => e.department === found?.name))
        setChartData(tRes.data || [])
      })
      .catch((err) => {
        if (cancelled) {
          return
        }
        setError(err instanceof Error ? err.message : 'Failed to load department details')
        setDepartment(null)
        setDepartmentCases([])
        setDepartmentEmployees([])
        setChartData([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const riskyUsers = React.useMemo(
    () =>
      [...departmentEmployees]
        .sort((a, b) => {
          const sa = a?.itsScore?.current || 0
          const sb = b?.itsScore?.current || 0
          return sb - sa
        })
        .slice(0, 6),
    [departmentEmployees]
  )

  const filteredEmployees = React.useMemo(() => {
    if (!employeeSearch.trim()) return departmentEmployees
    const needle = employeeSearch.toLowerCase()
    return departmentEmployees.filter((employee) => {
      return (
        employee.employeeId?.toLowerCase().includes(needle) ||
        employee.name?.toLowerCase().includes(needle)
      )
    })
  }, [departmentEmployees, employeeSearch])

  if (!department) {
    return (
      <AppShell>
        <div className="max-w-7xl mx-auto">
          <p className="text-muted-foreground">{error || 'Department not found'}</p>
        </div>
      </AppShell>
    )
  }

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto space-y-8">
        {loading ? (
          <GlassCard className="p-4 text-sm text-muted-foreground">Loading department analytics...</GlassCard>
        ) : null}
        {/* Header */}
        <div>
          <Button
            variant="ghost"
            className="mb-4 text-muted-foreground hover:text-foreground"
            onClick={() => router.push('/admin/app/departments')}
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Departments
          </Button>
          <h1 className="text-4xl font-bold text-foreground">
            {department.name}
          </h1>
          <p className="text-muted-foreground mt-2">
            Department security overview and risk analysis
          </p>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <GlassCard glow className="p-6">
            <p className="text-sm font-semibold text-muted-foreground mb-2 uppercase">
              Risk Score
            </p>
            <p className="text-4xl font-bold text-primary mb-2">
              {Math.round((department.avgThreatScore || 0) * 100)}%
            </p>
            <p className="text-xs text-muted-foreground">Ensemble UEBA score</p>
          </GlassCard>

          <GlassCard glow className="p-6">
            <p className="text-sm font-semibold text-muted-foreground mb-2 uppercase">
              Active Alerts
            </p>
            <p className="text-4xl font-bold text-yellow-400 mb-2">
              {department.activeAlerts}
            </p>
            <p className="text-xs text-muted-foreground">Pending review</p>
          </GlassCard>

          <GlassCard glow className="p-6">
            <p className="text-sm font-semibold text-muted-foreground mb-2 uppercase">
              Open Cases
            </p>
            <p className="text-4xl font-bold text-red-400 mb-2">
              {department.employees}
            </p>
            <p className="text-xs text-muted-foreground">Under investigation</p>
          </GlassCard>
        </div>

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <GlassCard glow className="p-6">
            <h2 className="text-lg font-semibold text-foreground mb-6">
              Risk Trend
            </h2>
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis stroke="hsl(var(--muted-foreground))" />
                <YAxis stroke="hsl(var(--muted-foreground))" />
                <Tooltip
                  contentStyle={{
                    background: 'hsl(var(--card))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: '8px',
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="threatScore"
                  stroke="hsl(var(--primary))"
                  strokeWidth={2}
                />
              </LineChart>
            </ResponsiveContainer>
          </GlassCard>

          <GlassCard glow className="p-6">
            <h2 className="text-lg font-semibold text-foreground mb-6">
              DLP Triggers Summary
            </h2>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={chartData.slice(0, 5)}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis stroke="hsl(var(--muted-foreground))" />
                <YAxis stroke="hsl(var(--muted-foreground))" />
                <Tooltip
                  contentStyle={{
                    background: 'hsl(var(--card))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: '8px',
                  }}
                />
                <Bar dataKey="alerts" fill="hsl(var(--primary))" />
              </BarChart>
            </ResponsiveContainer>
          </GlassCard>
        </div>

        {/* Top Risky Users */}
        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-red-400" />
            Top Risky Users
          </h2>
          <div className="space-y-4">
            <div className="max-w-md">
              <Input
                value={employeeSearch}
                onChange={(e) => setEmployeeSearch(e.target.value)}
                placeholder="Search employees by ID or name"
                className="bg-card/50 border-border/40 text-foreground placeholder:text-muted-foreground focus:border-primary"
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredEmployees.length ? (
                filteredEmployees.map((employee: any) => (
                  <EmployeeSummaryCard key={employee.employeeId} employee={employee} />
                ))
              ) : (
                riskyUsers.map((employee: any) => (
                  <EmployeeSummaryCard key={employee.employeeId} employee={employee} />
                ))
              )}
            </div>
            {!filteredEmployees.length && !riskyUsers.length ? (
              <p className="text-sm text-muted-foreground">No high-risk users available for this department.</p>
            ) : null}
          </div>
        </GlassCard>

        {/* Cases Table */}
        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-4">
            Cases for {department.name}
          </h2>
          {departmentCases.length > 0 ? (
            <div className="space-y-3">
              {departmentCases.map((caseItem) => (
                <div
                  key={caseItem.id}
                  className="flex items-center justify-between p-4 rounded-xl bg-card/40 border border-border/30 hover:bg-card/60 transition-all"
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-1">
                      <SeverityBadge severity={caseItem.severity as any} />
                      <p className="font-semibold text-foreground">
                      {caseItem.caseId || caseItem.id}
                      </p>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {caseItem.user_id || caseItem.employee || 'Unknown'}
                    </p>
                  </div>
                  <div className="text-right ml-4">
                    <p className="text-sm text-muted-foreground">{caseItem.createdAt ? new Date(caseItem.createdAt).toLocaleString() : caseItem.time}</p>
                    <SeverityBadge status={caseItem.status as any} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground text-center py-8">
              No cases for this department
            </p>
          )}
        </GlassCard>
      </div>
    </AppShell>
  )
}
