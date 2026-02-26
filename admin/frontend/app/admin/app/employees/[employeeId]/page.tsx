'use client'

import React from 'react'
import { useNavigate, useParams } from 'react-router-dom'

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
  const router = useNavigate()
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
  const [securityEvents, setSecurityEvents] = React.useState<any[]>([])
  const [securitySummary, setSecuritySummary] = React.useState<any | null>(null)
  const [modalOpen, setModalOpen] = React.useState(false)
  const [selectedEvidenceId, setSelectedEvidenceId] = React.useState('')
  const [evidenceById, setEvidenceById] = React.useState<Record<string, string>>({})
  const inFlightRef = React.useRef(false)

  const loadEmployeeData = React.useCallback(async (background = false) => {
    if (!hasEmployeeId) {
      if (!background) {
        setLoading(false)
        setError('Invalid employee selection. Please open an employee card again.')
      }
      return
    }
    if (inFlightRef.current) return
    inFlightRef.current = true

    if (!background) {
      setLoading(true)
      setError('')
    }

    try {
      const [employeeRes, trackingRes, sessionsRes, alertsRes, screenshotsRes, casesRes, securityRes] = await Promise.all([
        adminApi.employeeDetail(employeeId),
        adminApi.employeeTrackingData(employeeId, { limit: 100, timeRange: '7d' }),
        adminApi.employeeSessions(employeeId, { limit: 20, timeRange: '7d' }),
        adminApi.employeeAlerts(employeeId, { limit: 20 }),
        adminApi.employeeScreenshots(employeeId, { limit: 12 }),
        adminApi.cases({ userId: employeeId, limit: 20 }),
        adminApi.employeeSecurityEvents(employeeId, { limit: 100 }),
      ])
      setEmployee(employeeRes.employee || null)
      setTrackingData(trackingRes.data || [])
      setSessions(sessionsRes.sessions || [])
      setAlerts(alertsRes.alerts || [])
      setScreenshots(screenshotsRes.screenshots || [])
      setCases(casesRes.items || [])
      setSecurityEvents(securityRes.events || [])
      setSecuritySummary(securityRes.summary || null)
    } catch (err) {
      if (!background) {
        setError(err instanceof Error ? err.message : 'Failed to load employee details')
      }
    } finally {
      inFlightRef.current = false
      if (!background) setLoading(false)
    }
  }, [employeeId, hasEmployeeId])

  React.useEffect(() => {
    void loadEmployeeData(false)
  }, [loadEmployeeData])

  React.useEffect(() => {
    if (!hasEmployeeId) return
    const pollMs = Number(import.meta.env.VITE_ADMIN_REALTIME_POLL_MS || 15000)
    const id = setInterval(() => {
      void loadEmployeeData(true)
    }, Number.isFinite(pollMs) ? Math.max(5000, pollMs) : 15000)
    return () => clearInterval(id)
  }, [employeeId, hasEmployeeId])

  const chartData = React.useMemo(() => {
    const points = trackingData
      .slice()
      .sort(
        (a, b) =>
          new Date(a?.timestamp || 0).getTime() - new Date(b?.timestamp || 0).getTime()
      )
      .map((item) => ({
        time: item?.timestamp ? new Date(item.timestamp).toLocaleTimeString() : '',
        itsScore:
          typeof item?.itsScore?.value === 'number'
            ? Number(item.itsScore.value.toFixed(3))
            : null,
      }))
      .filter((p) => typeof p.itsScore === 'number')

    if (points.length > 0) return points

    const fallbackScore =
      typeof employee?.itsScore?.current === 'number'
        ? Number(employee.itsScore.current.toFixed(3))
        : null

    if (fallbackScore !== null) {
      return [{ time: 'Now', itsScore: fallbackScore }]
    }

    return []
  }, [employee?.itsScore?.current, trackingData])

  const latestScore =
    chartData.length > 0
      ? chartData[chartData.length - 1]?.itsScore
      : employee?.itsScore?.current || 0

  const behaviorSummary = React.useMemo(() => {
    const clipboardBreakdown: Record<string, number> = { pii: 0, credential: 0, code: 0, normal: 0 }
    const filetypeCounts: Record<string, number> = {}
    const sensitiveDirectoryHits: Record<string, number> = {}
    const timeline: Array<{
      time: string
      title: string
      detail: string
      risk: 'low' | 'medium' | 'high' | 'critical'
    }> = []

    trackingData.slice(0, 50).forEach((item: any) => {
      const behavior = item?.behavior || {}
      const clipboard = behavior?.clipboardMetadata
      if (clipboard?.classification) {
        const key = String(clipboard.classification).toLowerCase()
        clipboardBreakdown[key] = (clipboardBreakdown[key] || 0) + 1
      }
      const events = Array.isArray(behavior?.recentFileEvents) ? behavior.recentFileEvents : []
      events.forEach((evt: any) => {
        const filetype = evt?.filetype || 'unknown'
        filetypeCounts[filetype] = (filetypeCounts[filetype] || 0) + 1
        const dirClass = evt?.directory_class || evt?.directoryClass || 'Unknown'
        if (['Downloads', 'Desktop', 'ExternalDrive'].includes(dirClass)) {
          sensitiveDirectoryHits[dirClass] = (sensitiveDirectoryHits[dirClass] || 0) + 1
        }
      })
      if (behavior?.activeWindowTitle) {
        timeline.push({
          time: item?.timestamp ? new Date(item.timestamp).toLocaleTimeString() : '-',
          title: 'App Switch',
          detail: String(behavior.activeWindowTitle).slice(0, 80),
          risk: (item?.riskLevel || 'low') as 'low' | 'medium' | 'high' | 'critical',
        })
      }
      if (events.length) {
        const latest = events[events.length - 1]
        timeline.push({
          time: latest?.timestamp ? new Date(latest.timestamp).toLocaleTimeString() : '-',
          title: 'File Activity',
          detail: `${latest?.action || 'open'} ${latest?.filetype || 'unknown'}`,
          risk: (item?.riskLevel || 'low') as 'low' | 'medium' | 'high' | 'critical',
        })
      }
    })

    return {
      clipboardTotal: Object.values(clipboardBreakdown).reduce((a, b) => a + b, 0),
      clipboardBreakdown,
      filetypeCounts: Object.entries(filetypeCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6),
      sensitiveDirectoryHits,
      timeline: timeline.slice(-12).reverse(),
    }
  }, [trackingData])

  const securityTimeline = React.useMemo(
    () =>
      (securityEvents || []).map((event: any) => ({
        time: event?.ts ? new Date(event.ts).toLocaleString() : '-',
        type: event?.event_type || 'security_event',
        process: event?.process?.name || event?.app_name || '-',
        severity: event?.severity || 'low',
      })),
    [securityEvents]
  )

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
          <Button variant="outline" onClick={() => router(-1)} className="bg-transparent border-border/40">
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
                    {Math.round((latestScore || 0) * 100)}%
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
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={300}>
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="time" stroke="hsl(var(--muted-foreground))" />
                  <YAxis stroke="hsl(var(--muted-foreground))" domain={[0, 1]} />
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
                    stroke="#A855F7"
                    strokeWidth={3}
                    dot={{ r: 3, strokeWidth: 1, fill: '#A855F7' }}
                    activeDot={{ r: 5 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[300px] w-full rounded-lg border border-border/20 bg-card/20 flex items-center justify-center text-sm text-muted-foreground">
                No ITS score history available yet.
              </div>
            )}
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
          <h2 className="text-lg font-semibold text-foreground mb-4">Security Lockdown Status</h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-sm">
            <div className="rounded-lg border border-border/30 bg-card/40 p-3">
              <p className="text-muted-foreground">Monitoring Status</p>
              <p className="text-xl font-semibold text-foreground">
                {(employee?.status || '').toLowerCase() === 'active' ? 'Active' : 'Inactive'}
              </p>
            </div>
            <div className="rounded-lg border border-border/30 bg-card/40 p-3">
              <p className="text-muted-foreground">Encryption Lock State</p>
              <p className="text-xl font-semibold text-foreground">{securitySummary?.policyState || 'UNKNOWN'}</p>
            </div>
            <div className="rounded-lg border border-border/30 bg-card/40 p-3">
              <p className="text-muted-foreground">Agent Heartbeat Events</p>
              <p className="text-xl font-semibold text-foreground">{securitySummary?.total ?? 0}</p>
            </div>
            <div className="rounded-lg border border-border/30 bg-card/40 p-3">
              <p className="text-muted-foreground">Last Unlock</p>
              <p className="text-sm font-semibold text-foreground">
                {securitySummary?.lastUnlockTimestamp
                  ? new Date(securitySummary.lastUnlockTimestamp).toLocaleString()
                  : 'Never'}
              </p>
            </div>
          </div>
        </GlassCard>

        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-4">Protected File Access Status</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
            <div className="rounded-lg border border-border/30 bg-card/40 p-3">
              <p className="text-muted-foreground">Files Encrypted</p>
              <p className="text-xl font-semibold text-foreground">{securitySummary?.encryptedFiles ?? 0}</p>
            </div>
            <div className="rounded-lg border border-border/30 bg-card/40 p-3">
              <p className="text-muted-foreground">Blocked Access Attempts</p>
              <p className="text-xl font-semibold text-foreground">{securitySummary?.blockedAttempts ?? 0}</p>
            </div>
            <div className="rounded-lg border border-border/30 bg-card/40 p-3">
              <p className="text-muted-foreground">Policy State</p>
              <p className="text-xl font-semibold text-foreground">{securitySummary?.policyState || 'UNKNOWN'}</p>
            </div>
          </div>
        </GlassCard>

        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-4">Terminal Activity Timeline</h2>
          <div className="space-y-2">
            {securityTimeline
              .filter((event) => event.type === 'terminal_detected')
              .slice(0, 12)
              .map((event, idx) => (
                <div key={`${event.time}-${idx}`} className="rounded-lg border border-border/20 bg-card/30 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold text-foreground">{event.process}</p>
                    <SeverityBadge severity={event.severity as any} />
                  </div>
                  <p className="text-xs text-muted-foreground">{event.time}</p>
                </div>
              ))}
            {!securityTimeline.filter((event) => event.type === 'terminal_detected').length ? (
              <p className="text-sm text-muted-foreground">No terminal events detected.</p>
            ) : null}
          </div>
        </GlassCard>

        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-4">Critical System Activities Monitor</h2>
          <div className="space-y-2">
            {securityTimeline
              .filter((event) =>
                ['usb_activity', 'screen_recording_detected', 'compression_tool_detected', 'process_activity'].includes(
                  event.type
                )
              )
              .slice(0, 16)
              .map((event, idx) => (
                <div key={`${event.type}-${idx}`} className="rounded-lg border border-border/20 bg-card/30 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold text-foreground">{event.type}</p>
                    <SeverityBadge severity={event.severity as any} />
                  </div>
                  <p className="text-xs text-muted-foreground">{event.time}</p>
                  <p className="text-sm text-foreground">{event.process}</p>
                </div>
              ))}
            {!securityTimeline.filter((event) =>
              ['usb_activity', 'screen_recording_detected', 'compression_tool_detected', 'process_activity'].includes(
                event.type
              )
            ).length ? <p className="text-sm text-muted-foreground">No critical activity events detected.</p> : null}
          </div>
        </GlassCard>

        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-4">Clipboard Risk Indicators</h2>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-sm">
            <div className="rounded-lg border border-border/30 bg-card/40 p-3">
              <p className="text-muted-foreground">Total Events</p>
              <p className="text-xl font-semibold text-foreground">{behaviorSummary.clipboardTotal}</p>
            </div>
            {['pii', 'credential', 'code', 'normal'].map((key) => (
              <div key={key} className="rounded-lg border border-border/30 bg-card/40 p-3">
                <p className="text-muted-foreground capitalize">{key}</p>
                <p className="text-xl font-semibold text-foreground">{behaviorSummary.clipboardBreakdown[key] || 0}</p>
              </div>
            ))}
          </div>
        </GlassCard>

        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-4">Recent File Access Indicators</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-lg border border-border/30 bg-card/40 p-4">
              <p className="text-sm text-muted-foreground mb-2">Top File Types</p>
              <div className="space-y-2 text-sm">
                {behaviorSummary.filetypeCounts.map(([type, count]) => (
                  <div key={type} className="flex items-center justify-between">
                    <span className="text-foreground">{type}</span>
                    <span className="text-muted-foreground">{count}</span>
                  </div>
                ))}
                {!behaviorSummary.filetypeCounts.length ? (
                  <p className="text-muted-foreground">No file activity captured.</p>
                ) : null}
              </div>
            </div>
            <div className="rounded-lg border border-border/30 bg-card/40 p-4">
              <p className="text-sm text-muted-foreground mb-2">Sensitive Directory Hits</p>
              <div className="space-y-2 text-sm">
                {Object.entries(behaviorSummary.sensitiveDirectoryHits).map(([dir, count]) => (
                  <div key={dir} className="flex items-center justify-between">
                    <span className="text-foreground">{dir}</span>
                    <span className="text-muted-foreground">{count}</span>
                  </div>
                ))}
                {!Object.keys(behaviorSummary.sensitiveDirectoryHits).length ? (
                  <p className="text-muted-foreground">No sensitive directory indicators.</p>
                ) : null}
              </div>
            </div>
          </div>
        </GlassCard>

        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-4">Activity Timeline</h2>
          <div className="space-y-3">
            {behaviorSummary.timeline.map((event, idx) => (
              <div key={`${event.time}-${idx}`} className="rounded-lg border border-border/20 bg-card/30 p-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-foreground">{event.title}</p>
                  <SeverityBadge severity={event.risk as any} />
                </div>
                <p className="text-xs text-muted-foreground">{event.time}</p>
                <p className="text-sm text-foreground mt-1">{event.detail}</p>
              </div>
            ))}
            {!behaviorSummary.timeline.length ? (
              <p className="text-sm text-muted-foreground">Timeline will populate as new activity arrives.</p>
            ) : null}
          </div>
        </GlassCard>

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
                  <img
                    src={evidenceById[shot.artifactId]}
                    alt={shot.artifactId}
                    width={320}
                    height={112}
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
                {shot.safeSignals ? (
                  <div className="mt-2 rounded-md border border-border/30 bg-card/30 p-2 text-[11px] text-muted-foreground space-y-1">
                    <p className="font-semibold text-foreground text-xs">OpenCV Safe Signals</p>
                    <p>
                      Posture Concern:{' '}
                      <span className={(shot.safeSignals.postureConcern || shot.safeSignals?.attentionProxy?.headDownScore > 0.6) ? 'text-amber-300' : 'text-emerald-300'}>
                        {(shot.safeSignals.postureConcern || shot.safeSignals?.attentionProxy?.headDownScore > 0.6) ? 'Yes' : 'No'}
                      </span>{' '}
                      ({Math.round((shot.safeSignals?.confidence?.postureConcern || 0) * 100)}%)
                    </p>
                    <p>
                      Phone-like Object:{' '}
                      <span className={(shot.safeSignals.phoneLikeObject || shot.safeSignals?.phoneSignal?.phoneDetected) ? 'text-amber-300' : 'text-emerald-300'}>
                        {(shot.safeSignals.phoneLikeObject || shot.safeSignals?.phoneSignal?.phoneDetected) ? 'Yes' : 'No'}
                      </span>{' '}
                      ({Math.round(((shot.safeSignals?.confidence?.phoneLikeObject || shot.safeSignals?.phoneSignal?.confidence || 0) * 100))}%)
                    </p>
                    <p>
                      Multiple Persons:{' '}
                      <span className={(shot.safeSignals.multiplePersonsNearScreen || (shot.safeSignals?.shoulderSurfing?.personCount || 0) > 1 || (shot.safeSignals?.shoulderSurfing?.faceCount || 0) > 1) ? 'text-amber-300' : 'text-emerald-300'}>
                        {(shot.safeSignals.multiplePersonsNearScreen || (shot.safeSignals?.shoulderSurfing?.personCount || 0) > 1 || (shot.safeSignals?.shoulderSurfing?.faceCount || 0) > 1) ? 'Yes' : 'No'}
                      </span>{' '}
                      ({Math.round((shot.safeSignals?.confidence?.multiplePersonsNearScreen || 0) * 100)}%)
                    </p>
                    {shot.safeSignals?.screenIntelligence ? (
                      <p>
                        Sensitive Screen:{' '}
                        <span className="text-purple-300">
                          {shot.safeSignals.screenIntelligence.category || 'unknown'}
                        </span>{' '}
                        ({Math.round((shot.safeSignals.screenIntelligence.confidence || 0) * 100)}%)
                      </p>
                    ) : null}
                    {shot.safeSignals?.shoulderSurfing ? (
                      <p>
                        Face/Person Count:{' '}
                        <span className="text-foreground">
                          {shot.safeSignals.shoulderSurfing.faceCount ?? 0}/
                          {shot.safeSignals.shoulderSurfing.personCount ?? 0}
                        </span>
                      </p>
                    ) : null}
                    {shot.safeSignals?.attentionProxy ? (
                      <p>
                        Looking Away:{' '}
                        <span className="text-foreground">
                          {Math.round(shot.safeSignals.attentionProxy.percentLookingAway || 0)}%
                        </span>
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <div className="mt-2 rounded-md border border-border/20 bg-card/20 p-2 text-[11px] text-muted-foreground">
                    OpenCV safe signals not available for this artifact.
                  </div>
                )}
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




