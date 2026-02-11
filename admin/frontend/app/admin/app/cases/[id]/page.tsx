'use client'

import React, { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'

import { AppShell } from '@/components/app-shell'
import { GlassCard } from '@/components/glass-card'
import { SeverityBadge } from '@/components/severity-badge'
import { Timeline } from '@/components/timeline'
import { ReasonForAccessModal } from '@/components/reason-for-access-modal'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ArrowLeft, Zap, Lock, Download } from 'lucide-react'
import { adminApi } from '@/lib/api'

export default function CaseDetailPage() {
  const params = useParams<{ id: string }>()
  const router = useNavigate()
  const caseId = params?.id || ''
  const [modalOpen, setModalOpen] = useState(false)
  const [selectedEvidenceId, setSelectedEvidenceId] = useState('')
  const [caseStatus, setCaseStatus] = useState('investigating')
  const [detail, setDetail] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [evidenceDataById, setEvidenceDataById] = useState<Record<string, { mimeType: string; data: string }>>({})
  const [evidenceError, setEvidenceError] = useState('')

  React.useEffect(() => {
    let cancelled = false
    if (!caseId) return
    setLoading(true)
    setLoadError('')
    adminApi
      .caseDetail(caseId)
      .then((res) => {
        if (!cancelled) {
          setDetail(res)
          setCaseStatus(res.case?.status || 'investigating')
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load case')
          setDetail(null)
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [caseId])

  const handleRequestAccess = (evidenceId: string) => {
    setSelectedEvidenceId(evidenceId)
    setModalOpen(true)
  }

  const handleModalSubmit = async (reason: string) => {
    setEvidenceError('')
    if (!selectedEvidenceId) return
    try {
      const result = await adminApi.requestEvidenceAccess(selectedEvidenceId, {
        reasonCode: 'INVESTIGATION',
        reasonText: reason,
      })
      setEvidenceDataById((prev) => ({
        ...prev,
        [selectedEvidenceId]: {
          mimeType: result.artifact?.mimeType || 'image/jpeg',
          data: result.data,
        },
      }))
    } catch (error) {
      setEvidenceError(error instanceof Error ? error.message : 'Failed to fetch evidence')
    }
  }

  const caseItem = detail?.case
  const aiSummary = detail?.aiSummary
  const timeline = (detail?.events || []).map((e: any, idx: number) => ({
    id: String(idx + 1),
    timestamp: e.ts ? new Date(e.ts).toLocaleTimeString() : '-',
    title: e.event_type || 'Event',
    description: e.window_title || e.app_name || 'No details',
    type: 'evidence' as const,
  }))

  const topReasons = caseItem?.reasons || []
  const evidence = detail?.evidence || []

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto space-y-8">
        {loadError ? (
          <GlassCard className="p-4 border-red-500/30 bg-red-500/10 text-sm text-red-300">{loadError}</GlassCard>
        ) : null}
        {loading ? (
          <GlassCard className="p-4 text-sm text-muted-foreground">Loading case detail...</GlassCard>
        ) : null}

        <div>
          <Button
            variant="ghost"
            className="mb-4 text-muted-foreground hover:text-foreground"
            onClick={() => router('/admin/app/cases')}
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Cases
          </Button>

          <div className="flex items-start justify-between">
            <div>
              <h1 className="text-4xl font-bold text-foreground">{caseItem?.caseId || caseId}</h1>
              <p className="text-muted-foreground mt-2">{caseItem?.user_id || 'Unknown user'}</p>
            </div>
            <div className="text-right">
              <p className="text-sm text-muted-foreground mb-2">Status</p>
              <Select value={caseStatus} onValueChange={setCaseStatus}>
                <SelectTrigger className="w-40 bg-card/50 border-border/40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border/40">
                  <SelectItem value="open">Open</SelectItem>
                  <SelectItem value="investigating">Investigating</SelectItem>
                  <SelectItem value="closed">Closed</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <GlassCard glow className="p-6">
            <p className="text-sm font-semibold text-muted-foreground mb-2 uppercase">Risk Score</p>
            <p className="text-4xl font-bold text-primary mb-2">{Math.round((caseItem?.score || 0) * 100)}%</p>
            <p className="text-xs text-muted-foreground">Ensemble prediction</p>
          </GlassCard>

          <GlassCard glow className="p-6">
            <p className="text-sm font-semibold text-muted-foreground mb-2 uppercase">Severity</p>
            <div className="mt-2">
              <SeverityBadge severity={caseItem?.severity as any} />
            </div>
          </GlassCard>

          <GlassCard glow className="p-6">
            <p className="text-sm font-semibold text-muted-foreground mb-2 uppercase">Investigation Stage</p>
            <p className="text-xl font-bold text-foreground mt-2">{caseStatus.split('_').join(' ')}</p>
          </GlassCard>
        </div>

        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-6">Event Timeline</h2>
          <Timeline events={timeline} />
        </GlassCard>

        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-6 flex items-center gap-2">
            <Zap className="w-5 h-5 text-yellow-400" />
            Top Risk Factors
          </h2>
          <div className="space-y-3">
            {topReasons.length === 0 ? (
              <p className="text-sm text-muted-foreground">No reasons available</p>
            ) : (
              topReasons.map((item: any, idx: number) => (
                <div key={idx} className="flex items-center justify-between p-4 rounded-xl bg-card/40 border border-border/30">
                  <p className="font-semibold text-foreground">{item.reason || item.code || 'Signal'}</p>
                  <span className="text-sm text-primary">{item.impact || item.severity || '-'}</span>
                </div>
              ))
            )}
          </div>
        </GlassCard>

        {aiSummary?.summary ? (
          <GlassCard className="p-6">
            <h2 className="text-lg font-semibold text-foreground mb-3">AI Case Summary</h2>
            <p className="text-sm text-muted-foreground leading-relaxed">{aiSummary.summary}</p>
            {Array.isArray(aiSummary.topReasons) && aiSummary.topReasons.length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {aiSummary.topReasons.slice(0, 5).map((reason: string, idx: number) => (
                  <span key={idx} className="pill text-xs">{reason}</span>
                ))}
              </div>
            ) : null}
          </GlassCard>
        ) : null}

        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-6 flex items-center gap-2">
            <Lock className="w-5 h-5 text-red-400" />
            Evidence
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
            {evidence.map((ev: any) => (
              <div key={ev.artifactId} className="p-6 rounded-xl bg-card/40 border border-border/30 flex flex-col items-center justify-center text-center">
                <div className="w-12 h-12 rounded-xl bg-red-500/20 flex items-center justify-center mb-3">
                  <Lock className="w-6 h-6 text-red-300" />
                </div>
                <p className="font-semibold text-foreground mb-1">{ev.artifactId}</p>
                <p className="text-xs text-muted-foreground mb-4 capitalize">{ev.mimeType || 'artifact'}</p>
                <Button size="sm" variant="outline" className="border-red-500/30 text-red-300 hover:bg-red-500/10 w-full bg-transparent" onClick={() => handleRequestAccess(ev.artifactId)}>
                  Request Access
                </Button>
                {evidenceDataById[ev.artifactId] ? (
                  <img
                    src={`data:${evidenceDataById[ev.artifactId].mimeType};base64,${evidenceDataById[ev.artifactId].data}`}
                    alt={`Evidence ${ev.artifactId}`}
                    width={640}
                    height={360}
                    className="mt-4 h-auto w-full rounded-lg border border-border/40"
                  />
                ) : null}
              </div>
            ))}
          </div>

          {evidenceError ? (
            <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
              {evidenceError}
            </div>
          ) : null}

          <GlassCard className="p-4 bg-blue-500/10 border-blue-500/30">
            <p className="text-xs text-blue-300">Redacted evidence requires documented reason and admin approval.</p>
          </GlassCard>
        </GlassCard>

        <GlassCard className="p-6">
          <h2 className="text-lg font-semibold text-foreground mb-6 flex items-center gap-2">
            <Download className="w-5 h-5 text-blue-400" />
            Audit Trail
          </h2>
          <div className="space-y-3">
            {(caseItem?.actions || []).map((act: any, idx: number) => (
              <div key={idx} className="p-4 rounded-xl bg-card/40 border border-border/30">
                <div className="flex items-start justify-between mb-2">
                  <p className="font-semibold text-foreground">{act.action || 'Action'}</p>
                  <span className="text-xs text-muted-foreground">{act.at ? new Date(act.at).toLocaleString() : '-'}</span>
                </div>
                <p className="text-sm text-muted-foreground">{act.reason || 'No reason logged'}</p>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>

      <ReasonForAccessModal isOpen={modalOpen} onClose={() => setModalOpen(false)} onSubmit={handleModalSubmit} evidenceId={selectedEvidenceId} />
    </AppShell>
  )
}


