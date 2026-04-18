'use client'

import React, { useState } from 'react'
import { AppShell } from '@/components/app-shell'
import { StatCard } from '@/components/stat-card'
import { GlassCard } from '@/components/glass-card'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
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
  ReferenceLine,
  Cell,
} from 'recharts'
import {
  AlertTriangle,
  Activity,
  ShieldAlert,
  Users,
  FileText,
  Lock,
  Unlock,
  Power,
  BellRing,
  Shield,
} from 'lucide-react'
import { adminApi } from '@/lib/api'
import { Skeleton } from '@/components/ui/skeleton'
import { Input } from '@/components/ui/input'
import { EmployeeSummaryCard } from '@/components/employee-summary-card'
import GuardModePanel from '@/components/GuardModePanel'
import CollusionGraphPanel from '@/components/CollusionGraphPanel'
import CollusionAlertsFeed from '@/components/CollusionAlertsFeed'
import ForecastDashboard from '@/components/ForecastDashboard'
import ReportsPanel from '@/components/ReportsPanel'
import NLQueryInterface from '@/components/NLQueryInterface'
import { filterEmployeesForCards } from '@/lib/employeeSearch'

type ServiceStatus = {
  name: string
  online: boolean
}

function extractArray(response: any) {
  if (Array.isArray(response)) return response
  if (response?.items) return response.items
  if (response?.data) return response.data
  if (response?.employees) return response.employees
  if (response?.workspaces) return response.workspaces
  if (response?.decisions) return response.decisions
  return []
}

function getEmployeeScore(employee: any) {
  return Number(
    employee?.itsScore?.current ??
      employee?.currentITSScore ??
      employee?.its_score ??
      employee?.score ??
      0
  )
}

function getEmployeeStatus(employee: any) {
  return String(employee?.status || employee?.riskLevel || '').toLowerCase()
}

function timeAgo(date?: string) {
  if (!date) return 'just now'
  const seconds = Math.floor((Date.now() - new Date(date).getTime()) / 1000)
  if (seconds < 60) return `${Math.max(seconds, 0)}s ago`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86400)}d ago`
}

function formatFeedActor(item: any) {
  const actor = String(item?.triggeredBy || item?.actorId || item?.payload?.triggeredBy || 'system').trim()
  if (!actor) return 'System'
  if (/^[a-f0-9]{24}$/i.test(actor)) return 'Admin Console'
  if (actor === 'system') return 'System'
  return actor
}

function formatFeedTarget(item: any) {
  const target = String(item?.employeeId || item?.payload?.employeeId || item?.resourceId || 'platform').trim()
  if (!target) return 'platform'
  return target
}

function describeFeedItem(item: any) {
  const action = String(item?.type || item?.action || 'activity').toLowerCase()
  const actor = formatFeedActor(item)
  const target = formatFeedTarget(item)
  const code = String(item?.payload?.code || item?.data?.code || '').toUpperCase()
  const occurrenceCount = Number(item?.payload?.occurrenceCount || item?.data?.occurrenceCount || 0)
  const peakConfidence = Number(item?.payload?.peakConfidence || item?.data?.peakConfidence || 0)

  if (code === 'REPEATED_PHONE_DETECTION' || action.includes('phone_detection_repeated')) {
    const countText = occurrenceCount > 0 ? `${occurrenceCount} times` : 'repeatedly'
    const confidenceText = peakConfidence > 0 ? ` (${Math.round(peakConfidence * 100)}% peak confidence)` : ''
    return `Phone-like object detected ${countText} for ${target}${confidenceText}`
  }
  if (action.includes('unlock')) return `${actor} unlocked ${target}`
  if (action.includes('lock')) return `${actor} locked ${target}`
  if (action.includes('shutdown')) return `${actor} initiated shutdown for ${target}`
  if (action.includes('alert')) return `${actor} sent an alert for ${target}`
  if (action.includes('threat')) return `Threat workflow triggered for ${target}`
  return `${actor} updated ${target}`
}

function feedAccent(action: string) {
  const key = String(action || '').toLowerCase()
  if (key.includes('phone_detection_repeated') || key.includes('phone')) {
    return {
      icon: BellRing,
      ring: 'from-fuchsia-500/30 via-fuchsia-500/12 to-transparent',
      iconWrap: 'bg-fuchsia-500/15 text-fuchsia-200 border-fuchsia-500/20',
      border: 'border-fuchsia-500/10 hover:border-fuchsia-400/20',
    }
  }
  if (key.includes('lock') || key.includes('threat')) {
    return {
      icon: Lock,
      ring: 'from-red-500/30 via-red-500/10 to-transparent',
      iconWrap: 'bg-red-500/15 text-red-300 border-red-500/20',
      border: 'border-red-500/10 hover:border-red-400/20',
    }
  }
  if (key.includes('unlock')) {
    return {
      icon: Unlock,
      ring: 'from-emerald-500/25 via-emerald-500/10 to-transparent',
      iconWrap: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/20',
      border: 'border-emerald-500/10 hover:border-emerald-400/20',
    }
  }
  if (key.includes('shutdown')) {
    return {
      icon: Power,
      ring: 'from-amber-500/25 via-amber-500/10 to-transparent',
      iconWrap: 'bg-amber-500/15 text-amber-200 border-amber-500/20',
      border: 'border-amber-500/10 hover:border-amber-400/20',
    }
  }
  if (key.includes('alert')) {
    return {
      icon: BellRing,
      ring: 'from-blue-500/25 via-blue-500/10 to-transparent',
      iconWrap: 'bg-blue-500/15 text-blue-200 border-blue-500/20',
      border: 'border-blue-500/10 hover:border-blue-400/20',
    }
  }
  return {
    icon: Shield,
    ring: 'from-white/10 via-white/5 to-transparent',
    iconWrap: 'bg-white/10 text-white/70 border-white/10',
    border: 'border-white/10 hover:border-white/15',
  }
}

function ActionBadge({ type }: { type: string }) {
  const key = String(type || '').toLowerCase()
  const style = key === 'phone_detection_repeated'
    ? 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/30'
    : key === 'threat_detected'
    ? 'bg-red-500/20 text-red-400 border-red-500/30'
    : key === 'workspace_access_granted'
      ? 'bg-green-500/20 text-green-400 border-green-500/30'
      : key === 'workspace_access_denied'
        ? 'bg-red-500/20 text-red-400 border-red-500/30'
        : key === 'ai_super_admin_decision'
          ? 'bg-purple-500/20 text-purple-400 border-purple-500/30'
          : key.startsWith('workspace_access_')
            ? 'bg-blue-500/20 text-blue-400 border-blue-500/30'
            : 'bg-white/10 text-white/60 border-white/10'

  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${style}`}>
      {key === 'phone_detection_repeated' ? 'phone detection alert' : key.replace(/_/g, ' ') || 'activity'}
    </span>
  )
}

function EmptyTrendState() {
  return (
    <div className="flex h-64 flex-col items-center justify-center text-white/30">
      <div className="mb-3 text-4xl">📊</div>
      <p className="text-sm">No score history yet</p>
      <p className="mt-1 text-xs">Scores will appear as employees are monitored</p>
    </div>
  )
}

export default function DashboardPage() {
  const [timeRange, setTimeRange] = useState('daily')
  const [chartData, setChartData] = useState<any[]>([])
  const [employees, setEmployees] = useState<any[]>([])
  const [employeeTotal, setEmployeeTotal] = useState(0)
  const [auditItems, setAuditItems] = useState<any[]>([])
  const [auditTotal, setAuditTotal] = useState(0)
  const [employeeSearch, setEmployeeSearch] = useState('')
  const [employeesLoading, setEmployeesLoading] = useState(false)
  const [services, setServices] = useState<ServiceStatus[]>([])
  const [collusionAlerts, setCollusionAlerts] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const inFlightRef = React.useRef(false)

  const loadServiceStatus = React.useCallback(async () => {
    try {
      const health = await adminApi.systemHealth()
      setServices([
        { name: 'ML Model', online: health.services?.ml?.online ?? false },
        { name: 'Employee Backend', online: health.services?.employeeBackend?.online ?? false },
        { name: 'Admin Backend', online: health.services?.adminBackend?.online ?? false },
        { name: 'Inngest', online: health.services?.inngest?.online ?? false },
      ])
    } catch {
      setServices([
        { name: 'ML Model', online: false },
        { name: 'Employee Backend', online: false },
        { name: 'Admin Backend', online: true },
        { name: 'Inngest', online: false },
      ])
    }
  }, [])

  const loadDashboardData = React.useCallback(async (background = false) => {
    if (inFlightRef.current) return
    inFlightRef.current = true
    if (!background) {
      setLoading(true)
      setError('')
    }

    try {
      const [employeeRes, auditRes, chartAuditRes] = await Promise.all([
        adminApi.employees({ limit: 100 }),
        adminApi.audit({ limit: 10 }),
        adminApi.audit({ type: 'threat_detected', limit: 50 }),
      ])

      const nextEmployees = (
        employeeRes?.employees ||
        employeeRes?.items ||
        employeeRes?.data ||
        (Array.isArray(employeeRes) ? employeeRes : [])
      ) as any[]
      const employeeCount = Number(employeeRes?.total || employeeRes?.count || nextEmployees.length || 0)

      const nextAudit = extractArray(auditRes)
      const nextAuditItems = Array.isArray(nextAudit) ? nextAudit : []
      const chartAuditItems = extractArray(chartAuditRes)
      let nextChartData = (Array.isArray(chartAuditItems) ? chartAuditItems : [])
        .filter((item) => typeof item?.triggerScore === 'number')
        .map((item) => ({
          time: new Date(item.timestamp || item.at || item.createdAt).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
          its_score: Number(item.triggerScore || 0),
          employee: item.employeeId || item.resourceId || 'unknown',
        }))

      if (!nextChartData.length && nextEmployees.length > 0) {
        const firstEmployeeId = nextEmployees[0]?.employeeId || nextEmployees[0]?._id
        if (firstEmployeeId) {
          const trackingRes = await adminApi.employeeTrackingData(firstEmployeeId, { limit: 20, timeRange: '7d' })
          const scores = trackingRes?.scores || trackingRes?.data || trackingRes?.itsScores || []
          nextChartData = (Array.isArray(scores) ? scores : [])
            .map((score) => ({
              time: new Date(score.timestamp || score.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              }),
              its_score: Number(score?.its_score ?? score?.score ?? score?.itsScore?.value ?? 0),
            }))
            .filter((point) => !Number.isNaN(point.its_score))
        }
      }

      setEmployees(nextEmployees)
      setEmployeeTotal(employeeCount)
      setAuditItems(nextAuditItems)
      setAuditTotal(Number(auditRes?.total || auditRes?.count || nextAuditItems.length || 0))
      setChartData(nextChartData)
    } catch (err) {
      if (!background) {
        setError(err instanceof Error ? err.message : 'Failed to load dashboard')
      }
    } finally {
      inFlightRef.current = false
      if (!background) setLoading(false)
    }
  }, [timeRange])

  const loadCollusionAlerts = React.useCallback(async () => {
    try {
      const response = await adminApi.collusionAlerts()
      setCollusionAlerts(Array.isArray(response?.alerts) ? response.alerts : [])
    } catch {
      setCollusionAlerts([])
    }
  }, [])

  React.useEffect(() => {
    void loadDashboardData(false)
    void loadServiceStatus()
    void loadCollusionAlerts()
  }, [loadDashboardData, loadServiceStatus, loadCollusionAlerts])

  React.useEffect(() => {
    const pollMs = Number(import.meta.env.VITE_ADMIN_REALTIME_POLL_MS || 15000)
    const id = setInterval(() => {
      void loadDashboardData(true)
      void loadServiceStatus()
      void loadCollusionAlerts()
    }, Number.isFinite(pollMs) ? Math.max(5000, pollMs) : 15000)
    return () => clearInterval(id)
  }, [loadDashboardData, loadServiceStatus, loadCollusionAlerts])

  React.useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      setEmployeesLoading(true)
      adminApi
        .employees({ search: employeeSearch, limit: 100 })
        .then((res) => {
          if (!cancelled) {
            const nextEmployees = (
              res?.employees ||
              res?.items ||
              res?.data ||
              (Array.isArray(res) ? res : [])
            ) as any[]
            setEmployees(nextEmployees)
            setEmployeeTotal(Number(res?.total || res?.count || nextEmployees.length || 0))
          }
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

  const severityBars = React.useMemo(() => {
    const counts = { critical: 0, high: 0, medium: 0, low: 0 }
    employees.forEach((employee) => {
      const score = getEmployeeScore(employee)
      if (score >= 0.7) counts.critical += 1
      else if (score >= 0.5) counts.high += 1
      else if (score >= 0.3) counts.medium += 1
      else counts.low += 1
    })

    return [
      { level: 'critical', alerts: counts.critical },
      { level: 'high', alerts: counts.high },
      { level: 'medium', alerts: counts.medium },
      { level: 'low', alerts: counts.low },
    ]
  }, [employees])

  const employeeCards = React.useMemo(
    () => filterEmployeesForCards(employees, employeeSearch),
    [employees, employeeSearch]
  )

  const activeCollusionAlert = React.useMemo(
    () =>
      collusionAlerts.find(
        (alert) => !alert?.resolvedByAdmin && Number(alert?.groupCollusionScore || 0) >= 0.65
      ) || null,
    [collusionAlerts]
  )

  const highRiskEmployees = React.useMemo(
    () =>
      [...employees]
        .filter((employee) => getEmployeeScore(employee) >= 0.5)
        .sort((a, b) => getEmployeeScore(b) - getEmployeeScore(a))
        .slice(0, 5),
    [employees]
  )

  const highRiskAlerts = React.useMemo(
    () => employees.filter((employee) => getEmployeeScore(employee) >= 0.7).length,
    [employees]
  )

  const activeIncidents = React.useMemo(
    () =>
      employees.filter((employee) => {
        const status = getEmployeeStatus(employee)
        return status === 'breached' || status === 'high_risk'
      }).length,
    [employees]
  )

  const chartTheme = {
    grid: 'rgba(255,255,255,0.05)',
    ticks: '#a0a0b8',
    tooltipBg: '#1a1a26',
    tooltipBorder: 'rgba(255,255,255,0.1)',
    line: '#4f8ef7',
    threshold: '#ef4444',
    severity: {
      critical: '#ef4444',
      high: '#f59e0b',
      medium: '#4f8ef7',
      low: '#22c55e',
    },
  }

  const metricCards = [
    {
      label: 'Total Cases',
      value: auditTotal,
      subtext: 'Audit-backed volume',
      trend: 'up' as const,
      accent: 'blue' as const,
      icon: <FileText className="h-5 w-5" />,
    },
    {
      label: 'High Risk Alerts',
      value: highRiskAlerts,
      subtext: 'ITS score >= 0.70',
      trend: highRiskAlerts > 0 ? ('up' as const) : ('neutral' as const),
      accent: 'red' as const,
      icon: <ShieldAlert className="h-5 w-5" />,
    },
    {
      label: 'Active Incidents',
      value: activeIncidents,
      subtext: 'Breached or high-risk',
      trend: activeIncidents > 0 ? ('up' as const) : ('neutral' as const),
      accent: 'amber' as const,
      icon: <Activity className="h-5 w-5" />,
    },
    {
      label: 'Employees',
      value: employeeTotal,
      subtext: 'Currently monitored',
      trend: 'up' as const,
      accent: 'green' as const,
      icon: <Users className="h-5 w-5" />,
    },
  ]

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto space-y-8">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-4xl font-bold text-foreground">Security Dashboard</h1>
            {activeCollusionAlert ? (
              <button
                type="button"
                onClick={() => document.getElementById('collusion-detection')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="inline-flex animate-pulse items-center rounded-full border border-red-500/30 bg-red-500/15 px-4 py-1.5 text-sm font-medium text-red-200 shadow-[0_0_0_1px_rgba(239,68,68,0.08)]"
              >
                🔗 Collusion Alert Active
              </button>
            ) : null}
          </div>
          <p className="text-muted-foreground mt-2">Real-time threat monitoring and case management</p>
        </div>

        {error ? (
          <GlassCard className="p-4 border-red-500/30 bg-red-500/10 text-sm text-red-300">{error}</GlassCard>
        ) : null}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {metricCards.map((card) => (
            <StatCard key={card.label} {...card} />
          ))}
        </div>

        <GuardModePanel />

        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <Skeleton key={idx} className="h-36 bg-white/10" />
            ))}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <GlassCard glow className="lg:col-span-2 p-6">
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-foreground">Risk Score Trend</h2>
              <Tabs value={timeRange} onValueChange={setTimeRange} className="w-auto">
                <TabsList className="border border-white/10 bg-white/[0.03]">
                  <TabsTrigger value="hourly" className="text-xs text-white/60 data-[state=active]:bg-blue-500/15 data-[state=active]:text-blue-300">Hour</TabsTrigger>
                  <TabsTrigger value="daily" className="text-xs text-white/60 data-[state=active]:bg-blue-500/15 data-[state=active]:text-blue-300">Day</TabsTrigger>
                  <TabsTrigger value="weekly" className="text-xs text-white/60 data-[state=active]:bg-blue-500/15 data-[state=active]:text-blue-300">Week</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            {chartData.length === 0 ? (
              <EmptyTrendState />
            ) : (
              <ResponsiveContainer width="100%" height={300}>
                <LineChart data={chartData} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                  <XAxis dataKey="time" stroke={chartTheme.ticks} tick={{ fill: chartTheme.ticks, fontSize: 11 }} />
                  <YAxis domain={[0, 1]} stroke={chartTheme.ticks} tick={{ fill: chartTheme.ticks, fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      background: chartTheme.tooltipBg,
                      border: `1px solid ${chartTheme.tooltipBorder}`,
                      borderRadius: '8px',
                      color: '#ffffff',
                    }}
                    labelStyle={{ color: '#ffffff' }}
                  />
                  <ReferenceLine y={0.7} stroke={chartTheme.threshold} strokeDasharray="4 4" label={{ value: 'Breach', fill: chartTheme.threshold, fontSize: 11 }} />
                  <Line type="monotone" dataKey="its_score" stroke={chartTheme.line} strokeWidth={2} dot={false} activeDot={{ r: 4, fill: chartTheme.line }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </GlassCard>

          <GlassCard glow className="p-6">
            <h2 className="text-lg font-semibold text-foreground mb-6">Alerts by Severity</h2>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={severityBars}>
                <CartesianGrid strokeDasharray="3 3" stroke={chartTheme.grid} />
                <XAxis dataKey="level" stroke={chartTheme.ticks} tick={{ fill: chartTheme.ticks, fontSize: 11 }} />
                <YAxis stroke={chartTheme.ticks} tick={{ fill: chartTheme.ticks, fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    background: chartTheme.tooltipBg,
                    border: `1px solid ${chartTheme.tooltipBorder}`,
                    borderRadius: '8px',
                    color: '#ffffff',
                  }}
                  labelStyle={{ color: '#ffffff' }}
                />
                <Bar dataKey="alerts" radius={[8, 8, 0, 0]}>
                  {severityBars.map((entry) => (
                    <Cell key={entry.level} fill={chartTheme.severity[entry.level as keyof typeof chartTheme.severity]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </GlassCard>
        </div>

        <section id="risk-forecast" className="space-y-6">
          <ForecastDashboard />
        </section>

        <section id="collusion-detection" className="space-y-6">
          <CollusionGraphPanel />
          <CollusionAlertsFeed
            alerts={collusionAlerts}
            onResolved={(alertId) =>
              setCollusionAlerts((current) =>
                current.map((alert) =>
                  alert.alertId === alertId
                    ? { ...alert, resolvedByAdmin: true, resolvedAt: new Date().toISOString() }
                    : alert
                )
              )
            }
          />
        </section>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.35fr_0.9fr]">
          <GlassCard className="p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-foreground">Recent Activity Feed</h2>
                <p className="mt-1 text-sm text-white/40">Latest audit and workflow activity across the platform</p>
              </div>
              <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-white/50">
                {auditItems.length} items
              </span>
            </div>
            <div className="space-y-2">
              {auditItems.map((item) => {
                const action = String(item.type || item.action || 'activity')
                const accent = feedAccent(action)
                const Icon = accent.icon

                return (
                  <div
                    key={item._id}
                    className={`group relative overflow-hidden rounded-2xl border bg-[linear-gradient(135deg,rgba(255,255,255,0.045),rgba(255,255,255,0.02))] px-4 py-4 transition-all duration-200 hover:-translate-y-0.5 hover:bg-[linear-gradient(135deg,rgba(255,255,255,0.06),rgba(255,255,255,0.025))] ${accent.border}`}
                  >
                    <div className={`pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r ${accent.ring}`} />
                    <div className="relative flex items-center gap-4">
                      <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${accent.iconWrap}`}>
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <ActionBadge type={action} />
                          <span className="text-xs uppercase tracking-[0.16em] text-white/30">
                            {timeAgo(item.timestamp || item.at || item.createdAt)}
                          </span>
                        </div>
                        <p className="mt-2 text-sm font-medium text-white/90">
                          {describeFeedItem(item)}
                        </p>
                        <p className="mt-1 text-xs text-white/40">
                          Actor: {formatFeedActor(item)} · Target: {formatFeedTarget(item)}
                        </p>
                      </div>
                    </div>
                  </div>
                )
              })}
              {!auditItems.length ? (
                <p className="py-8 text-center text-sm text-white/30">
                  No activity yet — start monitoring employees
                </p>
              ) : null}
            </div>
          </GlassCard>

          <GlassCard className="p-6">
            <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-foreground">
              <AlertTriangle className="w-5 h-5 text-red-400" />
              High-Risk Users
            </h2>
            <div className="space-y-3">
              {highRiskEmployees.map((employee) => (
                <EmployeeSummaryCard key={employee.employeeId} employee={employee} />
              ))}
              {!highRiskEmployees.length ? (
                <div className="rounded-lg border border-white/8 bg-white/[0.02] px-4 py-8 text-center text-sm text-white/35">
                  No employees are above 0.50 right now.
                </div>
              ) : null}
            </div>
          </GlassCard>
        </div>

        <ReportsPanel />

        <GlassCard className="p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-foreground">Employee Search</h2>
            <div className="w-full md:w-80">
              <Input
                value={employeeSearch}
                onChange={(e) => setEmployeeSearch(e.target.value)}
                placeholder="Search by employee ID or name"
                className="border-white/10 bg-white/[0.03] text-white placeholder:text-white/45 focus:border-blue-500"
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
              {employeeCards.slice(0, 6).map((employee) => (
                <EmployeeSummaryCard key={employee.employeeId} employee={employee} />
              ))}
            </div>
          )}
        </GlassCard>
      </div>
      <NLQueryInterface />
    </AppShell>
  )
}
