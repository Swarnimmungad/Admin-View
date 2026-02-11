'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import Image from 'next/image'
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts'
import { AppShell } from '@/components/app-shell'
import { GlassCard } from '@/components/glass-card'
import { Button } from '@/components/ui/button'
import { SeverityBadge } from '@/components/severity-badge'
import { ReasonForAccessModal } from '@/components/reason-for-access-modal'
import { adminApi } from '@/lib/api'

export default function EmployeeDetailPage() {
  const params = useParams<{ employeeId: string }>()
  const router = useRouter()
  const employeeId = decodeURIComponent(params?.employeeId || '')
  const hasEmployeeId = Boolean(employeeId && employeeId !== 'undefined' && employeeId !== 'null')

  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  const [employee, setEmployee] = React.useState<any | null>(null)
  const [trackingData, setTrackingData] = React.useState<any[]>([])
  const [sessions, setSessions] = React.useState<any[]>([])
  const [alerts, setAlerts] = React.useState<any[]>([])
  const [cases, setCases] = React.useState<any[]>([])
  const [screenshots, setScreenshots] = React.useState<any[]>([])
  const [modalOpen, setModalOpen] = React.useState(false)
  const [selectedEvidenceId, setSelectedEvidenceId] = React.useState('')
  const [evidenceById, setEvidenceById] = React.useState<Record<string, string>>({})

  React.useEffect(() => {
    if (!hasEmployeeId) {
      setLoading(false)
      setError('Invalid employee selection. Please open an employee card again.')
      return
    }

    let cancelled = false
    setLoading(true)
    setError('')

    Promise.all([
      adminApi.employeeDetail(employeeId),
      adminApi.employeeTrackingData(employeeId, { limit: 100, timeRange: '7d' }),
      adminApi.employeeSessions(employeeId, { limit: 20, timeRange: '7d' }),
      adminApi.employeeAlerts(employeeId, { limit: 20 }),
      adminApi.employeeScreenshots(employeeId, { limit: 12 }),
      adminApi.cases({ userId: employeeId, limit: 20 }),
    ])
      .then(([employeeRes, trackingRes, sessionsRes, alertsRes, screenshotsRes, casesRes]) => {
        if (cancelled) return
        setEmployee(employeeRes.employee || null)
        setTrackingData(trackingRes.data || [])
        setSessions(sessionsRes.sessions || [])
        setAlerts(alertsRes.alerts || [])
        setScreenshots(screenshotsRes.screenshots || [])
        setCases(casesRes.items || [])
      })
      .catch((err) => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Failed to load employee details')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [employeeId, hasEmployeeId])

  const chartData = trackingData
    .slice()
    .reverse()
    .map((item) => ({
      time: new Date(item.timestamp).toLocaleTimeString(),
      itsScore: Number((item?.itsScore?.value || 0).toFixed(3)),
    }))

  const handleRequestEvidence = async (reasonText: string) => {
    if (!selectedEvidenceId) return
    const res = await adminApi.requestEvidenceAccess(selectedEvidenceId, {
      reasonCode: 'INVESTIGATION',
      reasonText,
    })
    const mimeType = res?.artifact?.mimeType || 'image/webp'
    const data = res?.data || ''
    if (data) {
      setEvidenceById((prev) => ({
        ...prev,
        [selectedEvidenceId]: `data:${mimeType};base64,${data}`,
      }))
    }
  }

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto space-y-8">
        <div className="flex items-center gap-3">
          <Button variant="outline" onClick={() => router.back()} className="bg-transparent border-border/40">
            Back
          </Button>
          <h1 className="text-3xl font-bold text-foreground">
            Employee Detail {employee ? `• ${employee.employeeId}` : ''}
          </h1>
        </div>

        {error ? (
          <GlassCard className="p-4 border-red-500/30 bg-red-500/10 text-sm text-red-300">{error}</GlassCard>
        ) : null}

        {loading ? (
          <GlassCard className="p-4 text-sm text-muted-foreground">Loading employee data...</GlassCard>
        ) : null}

        {!loading && !error && !employee ? (
          <GlassCard className="p-4 text-sm text-muted-foreground">
            No employee data found for{' '}
            <span className="font-semibold text-foreground">{employeeId || 'unknown'}</span>.
          </GlassCard>
        ) : null}

        {employee ? (
          <GlassCard className="p-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider">Name</p>
                <p className="text-lg font-semibold text-foreground">{employee.name}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider">Employee ID</p>
                <p className="text-lg font-semibold text-foreground">{employee.employeeId}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider">Department</p>
                <p className="text-lg font-semibold text-foreground">{employee.department}</p>
              </div>
              <div className="flex items-end justify-between">
                <div>
                  <p className="text-xs text-muted-foreground uppercase tracking-wider">ITS Score</p>
                  <p className="text-lg font-semibold text-primary">
                    {Math.round((employee?.itsScore?.current || 0) * 100)}%
                  </p>
                </div>
                <SeverityBadge severity={(employee?.riskLevel || 'low') as any} />
              </div>
            </div>
          </GlassCard>
        ) : null}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <GlassCard className="lg:col-span-2 p-6">
            <h2 className="text-lg font-semibold text-foreground mb-4">ITS Score Trend</h2>
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="time" stroke="hsl(var(--muted-foreground))" />
                <YAxis stroke="hsl(var(--muted-foreground))" />
                <Tooltip
                  contentStyle={{
                    background: 'hsl(var(--card))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: 8,
                  }}
                />
                <Line
                  dataKey="itsScore"
                  type="monotone"
                  stroke="hsl(var(--primary))"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </GlassCard>

          <GlassCard className="p-6">
            <h2 className="text-lg font-semibold text-foreground mb-4">Recent Incidents</h2>
            <div className="space-y-3">
              {cases.slice(0, 6).map((caseItem) => (
                <div key={caseItem.caseId} className="p-3 rounded-lg bg-card/40 border border-border/30">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold text-foreground">{caseItem.caseId}</p>
                    <SeverityBadge severity={(caseItem.severity || 'low') as any} />
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {caseItem.createdAt ? new Date(caseItem.createdAt).toLocaleString() : '-'}
                  </p>
                </div>
              ))}
              {!cases.length ? <p className="text-sm text-muted-foreground">No incidents found.</p> : null}
            </div>
          </GlassCard>
        </div>

        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-4">Full Tracking Parameters</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground border-b border-border/30">
                  <th className="py-2 pr-4">Time</th>
                  <th className="py-2 pr-4">ITS</th>
                  <th className="py-2 pr-4">Typing Speed</th>
                  <th className="py-2 pr-4">Mouse Speed</th>
                  <th className="py-2 pr-4">Copy/Paste</th>
                </tr>
              </thead>
              <tbody>
                {trackingData.slice(0, 30).map((item) => (
                  <tr key={item._id} className="border-b border-border/10 text-foreground">
                    <td className="py-2 pr-4">{new Date(item.timestamp).toLocaleString()}</td>
                    <td className="py-2 pr-4">{Math.round((item?.itsScore?.value || 0) * 100)}%</td>
                    <td className="py-2 pr-4">{Math.round(item?.keystrokeDynamics?.typingSpeed || 0)}</td>
                    <td className="py-2 pr-4">{Math.round(item?.mouseMovement?.speed || 0)}</td>
                    <td className="py-2 pr-4">{Math.round(item?.systemUsage?.copyPasteActivity || 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </GlassCard>

        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-4">Evidence Thumbnails</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {screenshots.map((shot) => (
              <div key={shot.artifactId} className="rounded-lg border border-border/30 p-2 bg-card/40">
                {evidenceById[shot.artifactId] ? (
                  <Image
                    src={evidenceById[shot.artifactId]}
                    alt={shot.artifactId}
                    width={320}
                    height={112}
                    unoptimized
                    className="h-28 w-full object-cover rounded-md"
                  />
                ) : (
                  <div className="h-28 w-full rounded-md bg-black/30 flex items-center justify-center text-xs text-muted-foreground">
                    Access required
                  </div>
                )}
                <div className="mt-2 flex items-center justify-between gap-2">
                  <SeverityBadge severity={(shot.riskLevel || 'low') as any} />
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs bg-transparent"
                    onClick={() => {
                      setSelectedEvidenceId(shot.artifactId)
                      setModalOpen(true)
                    }}
                  >
                    View
                  </Button>
                </div>
              </div>
            ))}
            {!screenshots.length ? (
              <p className="text-sm text-muted-foreground col-span-full">No evidence available.</p>
            ) : null}
          </div>
        </GlassCard>

        <ReasonForAccessModal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          evidenceId={selectedEvidenceId}
          onSubmit={handleRequestEvidence}
        />
      </div>
    </AppShell>
  )
}


