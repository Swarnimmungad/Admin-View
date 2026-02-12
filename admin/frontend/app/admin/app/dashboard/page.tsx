'use client'

import React, { useState } from 'react'
import { AppShell } from '@/components/app-shell'
import { StatCard } from '@/components/stat-card'
import { SeverityBadge } from '@/components/severity-badge'
import { GlassCard } from '@/components/glass-card'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { AlertTriangle, ArrowRight } from 'lucide-react'
import { adminApi } from '@/lib/api'
import { Skeleton } from '@/components/ui/skeleton'
import { Input } from '@/components/ui/input'
import { EmployeeSummaryCard } from '@/components/employee-summary-card'
import { filterEmployeesForCards } from '@/lib/employeeSearch'

export default function DashboardPage() {
  const [timeRange, setTimeRange] = useState('daily')
  const [chartData, setChartData] = useState<any[]>([])
  const [departments, setDepartments] = useState<any[]>([])
  const [cases, setCases] = useState<any[]>([])
  const [stats, setStats] = useState<any>({})
  const [employeeSearch, setEmployeeSearch] = useState('')
  const [employees, setEmployees] = useState<any[]>([])
  const [employeesLoading, setEmployeesLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const inFlightRef = React.useRef(false)

  const loadDashboardData = React.useCallback(async (background = false) => {
    if (inFlightRef.current) return
    inFlightRef.current = true
    if (!background) {
      setLoading(true)
      setError('')
    }
    try {
      const [chartRes, deptRes, caseRes, dashRes] = await Promise.all([
        adminApi.chartData(timeRange, 20),
        adminApi.departments(),
        adminApi.cases({}),
        adminApi.dashboard(),
      ])
      setChartData(chartRes.data || [])
      setDepartments(deptRes.departments || [])
      setCases(caseRes.items || [])
      setStats(dashRes.data?.stats || dashRes.statistics || dashRes.stats || {})
    } catch (err) {
      if (!background) {
        setError(err instanceof Error ? err.message : 'Failed to load dashboard')
      }
    } finally {
      inFlightRef.current = false
      if (!background) setLoading(false)
    }
  }, [timeRange])

  React.useEffect(() => {
    void loadDashboardData(false)
  }, [loadDashboardData])

  React.useEffect(() => {
    const pollMs = Number(import.meta.env.VITE_ADMIN_REALTIME_POLL_MS || 15000)
    const id = setInterval(() => {
      void loadDashboardData(true)
    }, Number.isFinite(pollMs) ? Math.max(5000, pollMs) : 15000)
    return () => clearInterval(id)
  }, [loadDashboardData])

  React.useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      setEmployeesLoading(true)
      adminApi
        .employees({ search: employeeSearch, limit: 12 })
        .then((res) => {
          if (!cancelled) setEmployees(res.employees || [])
        })
        .catch(() => {
          if (!cancelled) setEmployees([])
        })
        .finally(() => {
          if (!cancelled) setEmployeesLoading(false)
        })
    }, 300)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [employeeSearch])

  const severityBars = React.useMemo(
    () =>
      ['low', 'medium', 'high', 'critical'].map((level) => ({
        level,
        alerts: cases.filter((c) => c.severity === level).length,
      })),
    [cases]
  )
  const employeeCards = React.useMemo(
    () => filterEmployeesForCards(employees, employeeSearch),
    [employees, employeeSearch]
  )

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto space-y-8">
        <div>
          <h1 className="text-4xl font-bold text-foreground">Security Dashboard</h1>
          <p className="text-muted-foreground mt-2">Real-time threat monitoring and case management</p>
        </div>

        {error ? (
          <GlassCard className="p-4 border-red-500/30 bg-red-500/10 text-sm text-red-300">{error}</GlassCard>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="Total Cases" value={cases.length} subtext="Current" trend="up" />
          <StatCard label="High Risk Alerts" value={cases.filter((c) => ['high', 'critical'].includes(c.severity)).length} subtext="Require action" trend="up" />
          <StatCard label="Active Incidents" value={cases.filter((c) => c.status !== 'closed').length} subtext="Under investigation" trend="neutral" />
          <StatCard label="Employees" value={stats.totalEmployees || 0} subtext="Synced" trend="down" />
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <Skeleton key={idx} className="h-36 bg-white/10" />
            ))}
          </div>
        ) : null}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <GlassCard glow className="lg:col-span-2 p-6">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-semibold text-foreground">Risk Score Trend</h2>
              <Tabs value={timeRange} onValueChange={setTimeRange} className="w-auto">
                <TabsList className="bg-card/50 border border-border/40">
                  <TabsTrigger value="hourly" className="text-xs">Hour</TabsTrigger>
                  <TabsTrigger value="daily" className="text-xs">Day</TabsTrigger>
                  <TabsTrigger value="weekly" className="text-xs">Week</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="time" stroke="hsl(var(--muted-foreground))" />
                <YAxis stroke="hsl(var(--muted-foreground))" />
                <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '8px' }} />
                <Line type="monotone" dataKey="threatScore" stroke="hsl(var(--primary))" strokeWidth={2} dot={{ fill: 'hsl(var(--primary))' }} />
              </LineChart>
            </ResponsiveContainer>
          </GlassCard>

          <GlassCard glow className="p-6">
            <h2 className="text-lg font-semibold text-foreground mb-6">Alerts by Severity</h2>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={severityBars}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="level" stroke="hsl(var(--muted-foreground))" />
                <YAxis stroke="hsl(var(--muted-foreground))" />
                <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '8px' }} />
                <Bar dataKey="alerts" fill="hsl(var(--primary))" />
              </BarChart>
            </ResponsiveContainer>
          </GlassCard>
        </div>

        <div>
          <h2 className="text-lg font-semibold text-foreground mb-4">Departments</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            {departments.map((dept) => (
              <GlassCard key={dept.name} hover className="p-4 cursor-pointer group">
                <h3 className="font-semibold text-foreground mb-3 group-hover:text-primary transition-colors">{dept.name}</h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between"><span className="text-muted-foreground">Risk Score</span><span className="font-semibold text-primary">{Math.round((dept.avgThreatScore || 0) * 100)}%</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">Alerts</span><span className="font-semibold">{dept.activeAlerts}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">Employees</span><span className="font-semibold">{dept.employees}</span></div>
                </div>
              </GlassCard>
            ))}
          </div>
        </div>

        <GlassCard className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="text-lg font-semibold text-foreground">Employee Search</h2>
            <div className="w-full md:w-80">
              <Input
                value={employeeSearch}
                onChange={(e) => setEmployeeSearch(e.target.value)}
                placeholder="Search by employee ID or name"
                className="bg-card/50 border-border/40 text-foreground placeholder:text-muted-foreground focus:border-primary"
              />
            </div>
          </div>
          {employeesLoading ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 3 }).map((_, idx) => (
                <Skeleton key={idx} className="h-36 bg-white/10" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {employeeCards.map((employee) => (
                <EmployeeSummaryCard key={employee.employeeId} employee={employee} />
              ))}
            </div>
          )}
        </GlassCard>

        <GlassCard className="lg:col-span-2 p-6">
          <h2 className="text-lg font-semibold text-foreground mb-4">Recent Cases</h2>
          <div className="space-y-3">
            {cases.slice(0, 6).map((caseItem) => (
              <div key={caseItem.caseId || caseItem.id} className="flex items-center justify-between p-4 rounded-xl bg-card/40 border border-border/30 hover:bg-card/60 hover:border-border/50 transition-all cursor-pointer group">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-1">
                    <SeverityBadge severity={caseItem.severity as any} />
                    <p className="font-semibold text-foreground text-sm">{caseItem.caseId || caseItem.id}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">{caseItem.user_id || caseItem.employee || 'Unknown'}</p>
                </div>
                <div className="text-right ml-4">
                  <p className="text-xs text-muted-foreground">{caseItem.createdAt ? new Date(caseItem.createdAt).toLocaleString() : '-'}</p>
                  <SeverityBadge status={caseItem.status as any} />
                </div>
                <ArrowRight className="w-4 h-4 ml-4 text-muted-foreground group-hover:text-primary transition-colors" />
              </div>
            ))}
          </div>
        </GlassCard>

        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-red-400" />
            High-Risk Users
          </h2>
          <div className="space-y-3">
            {cases
              .filter((c) => ['high', 'critical'].includes(c.severity))
              .slice(0, 4)
              .map((c, idx) => (
                <div key={idx} className="p-3 bg-card/40 rounded-lg">
                  <p className="text-sm font-semibold text-foreground">{c.user_id || 'Unknown'}</p>
                  <div className="flex items-center justify-between text-xs mt-2">
                    <span className="text-red-300">Severity: {c.severity}</span>
                    <span className="text-muted-foreground">{c.status}</span>
                  </div>
                </div>
              ))}
          </div>
        </GlassCard>
      </div>
    </AppShell>
  )
}
