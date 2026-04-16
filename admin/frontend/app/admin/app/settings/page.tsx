'use client'

import React, { useState } from 'react'
import { AppShell } from '@/components/app-shell'
import { GlassCard } from '@/components/glass-card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Settings, Shield, AlertCircle, Save } from 'lucide-react'
import { adminApi } from '@/lib/api'

const tabClass =
  'rounded-md px-5 py-2 text-sm font-semibold text-[#888] data-[state=active]:bg-[#2a2a4a] data-[state=active]:text-white'

export default function SettingsPage() {
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [rawConfig, setRawConfig] = useState<any>(null)
  const [ocrKeywordsText, setOcrKeywordsText] = useState('')
  const [retentionDays, setRetentionDays] = useState(30)
  const [settings, setSettings] = useState({
    eventTriggered: true,
    maxPerIncident: 5,
    dlpBulkLimit: 100,
    compressionSpike: 50,
    personalDomain: true,
    scoreThreshold: 70,
    dedupeWindow: 24,
    reasonRequired: true,
    twoStepConfirm: true,
  })

  React.useEffect(() => {
    let cancelled = false
    adminApi
      .getConfig()
      .then((res) => {
        if (cancelled) return
        const cfg = res.config || {}
        setRawConfig(cfg)
        setSettings({
          eventTriggered: cfg?.evidence?.event_triggered_thumbnails ?? true,
          maxPerIncident: cfg?.evidence?.thumbnail_max_per_incident ?? 5,
          dlpBulkLimit: cfg?.dlp?.bulk_copy_threshold_mb ?? 100,
          compressionSpike: cfg?.dlp?.compression_spike_threshold ?? 3,
          personalDomain: (cfg?.dlp?.personal_domains_denylist || []).length > 0,
          scoreThreshold: Math.round((cfg?.alerts?.score_thresholds?.high ?? 0.7) * 100),
          dedupeWindow: cfg?.alerts?.dedupe_window_minutes ?? 60,
          reasonRequired: cfg?.admin_actions?.require_reason_for_access ?? true,
          twoStepConfirm: cfg?.admin_actions?.lock_device_requires_2step ?? true,
        })
        setOcrKeywordsText((cfg?.evidence?.ocr_triggers || []).join('\n'))
        setRetentionDays(cfg?.privacy?.retention_days_thumbnails ?? 30)
      })
      .catch((err) => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Failed to load settings')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  const handleSave = async () => {
    setSaveStatus('saving')
    setError('')
    try {
      const nextConfig = {
        ...(rawConfig || {}),
        evidence: {
          ...(rawConfig?.evidence || {}),
          event_triggered_thumbnails: settings.eventTriggered,
          thumbnail_max_per_incident: settings.maxPerIncident,
          ocr_triggers: ocrKeywordsText
            .split('\n')
            .map((word) => word.trim())
            .filter(Boolean),
        },
        dlp: {
          ...(rawConfig?.dlp || {}),
          bulk_copy_threshold_mb: settings.dlpBulkLimit,
          compression_spike_threshold: settings.compressionSpike,
          personal_domains_denylist: settings.personalDomain
            ? rawConfig?.dlp?.personal_domains_denylist || [
                'gmail.com',
                'drive.google.com',
                'dropbox.com',
              ]
            : [],
        },
        alerts: {
          ...(rawConfig?.alerts || {}),
          score_thresholds: {
            ...(rawConfig?.alerts?.score_thresholds || {}),
            high: Math.max(0, Math.min(1, settings.scoreThreshold / 100)),
          },
          dedupe_window_minutes: settings.dedupeWindow,
        },
        admin_actions: {
          ...(rawConfig?.admin_actions || {}),
          require_reason_for_access: settings.reasonRequired,
          lock_device_requires_2step: settings.twoStepConfirm,
        },
        privacy: {
          ...(rawConfig?.privacy || {}),
          retention_days_thumbnails: retentionDays,
        },
      }

      const updated = await adminApi.updateConfig(nextConfig)
      setRawConfig(updated.config || nextConfig)
      setSaveStatus('saved')
      setTimeout(() => setSaveStatus('idle'), 2000)
    } catch (err) {
      setSaveStatus('idle')
      setError(err instanceof Error ? err.message : 'Failed to save settings')
    }
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl space-y-8">
        <div>
          <h1 className="flex items-center gap-3 text-4xl font-bold text-foreground">
            <Settings className="h-8 w-8 text-[#1a9e6e]" />
            System Configuration
          </h1>
          <p className="mt-2 text-muted-foreground">
            Manage Admin View detection rules, thresholds, and administrative policies.
          </p>
        </div>

        {saveStatus !== 'idle' ? (
          <GlassCard
            className={`p-4 text-sm ${
              saveStatus === 'saved'
                ? 'border-[#1a9e6e]/30 bg-[#1a9e6e]/10 text-[#8ee0ba]'
                : 'border-[#1a9e6e]/30 bg-[#1a9e6e]/10 text-[#8ee0ba]'
            }`}
          >
            {saveStatus === 'saving' ? 'Saving...' : 'Settings saved successfully'}
          </GlassCard>
        ) : null}

        {loading ? (
          <GlassCard className="border-amber-500/30 bg-amber-500/10 p-6 text-sm text-amber-300">
            Configuration loading... If this persists, check admin backend connection.
          </GlassCard>
        ) : null}
        {error && !loading ? (
          <GlassCard className="border-red-500/30 bg-red-500/10 p-6 text-sm text-red-200">
            <p className="font-semibold text-red-300">Could not load system configuration.</p>
            <p className="mt-2 text-red-200/80">{error}</p>
          </GlassCard>
        ) : null}

        <Tabs defaultValue="evidence" className="w-full">
          <TabsList className="rounded-lg bg-[#1a1a2e] p-1">
            <TabsTrigger value="evidence" className={tabClass}>
              Evidence
            </TabsTrigger>
            <TabsTrigger value="dlp" className={tabClass}>
              DLP Thresholds
            </TabsTrigger>
            <TabsTrigger value="alerts" className={tabClass}>
              Alerts
            </TabsTrigger>
            <TabsTrigger value="admin" className={tabClass}>
              Admin Actions
            </TabsTrigger>
          </TabsList>

          <TabsContent value="evidence" className="mt-6 space-y-6">
            <GlassCard className="border-white/10 bg-[#12121f] p-8">
              <h2 className="mb-8 flex items-center gap-3 text-2xl font-bold text-foreground">
                <Shield className="h-6 w-6 text-[#1a9e6e]" />
                Evidence Configuration
              </h2>

              <div className="space-y-8">
                <div className="border-b border-border/40 pb-8">
                  <div className="mb-4 flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-lg font-semibold text-foreground">
                        Event-Triggered Thumbnails
                      </h3>
                      <p className="mt-2 text-sm text-muted-foreground">
                        Automatically generate evidence thumbnails on alert generation.
                      </p>
                    </div>
                    <Switch
                      checked={settings.eventTriggered}
                      onCheckedChange={(checked) =>
                        setSettings({
                          ...settings,
                          eventTriggered: checked,
                        })
                      }
                    />
                  </div>
                </div>

                <div className="border-b border-border/40 pb-8">
                  <label className="block">
                    <p className="mb-2 text-lg font-semibold text-foreground">
                      Max Evidence Per Incident
                    </p>
                    <p className="mb-4 text-sm text-muted-foreground">
                      Maximum number of evidence items to collect per incident.
                    </p>
                    <Input
                      type="number"
                      value={settings.maxPerIncident}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          maxPerIncident: parseInt(e.target.value),
                        })
                      }
                      className="max-w-xs border-white/10 bg-[#1e1e32] text-foreground"
                    />
                  </label>
                </div>

                <div className="border-b border-border/40 pb-8">
                  <p className="mb-4 text-lg font-semibold text-foreground">
                    OCR Keywords List
                  </p>
                  <textarea
                    className="h-24 w-full rounded-lg border border-white/10 bg-[#1e1e32] p-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-[#1a9e6e] focus:outline-none"
                    placeholder="Add keywords (one per line) for OCR detection..."
                    value={ocrKeywordsText}
                    onChange={(e) => setOcrKeywordsText(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block">
                    <p className="mb-2 text-lg font-semibold text-foreground">
                      Evidence Retention Period
                    </p>
                    <p className="mb-4 text-sm text-muted-foreground">
                      Number of days to retain evidence before deletion.
                    </p>
                    <div className="flex items-center gap-4">
                      <Input
                        type="number"
                        value={retentionDays}
                        onChange={(e) => setRetentionDays(parseInt(e.target.value || '0', 10))}
                        className="max-w-xs border-white/10 bg-[#1e1e32] text-foreground"
                      />
                      <span className="text-sm text-muted-foreground">days</span>
                    </div>
                  </label>
                </div>
              </div>
            </GlassCard>
          </TabsContent>

          <TabsContent value="dlp" className="mt-6 space-y-6">
            <GlassCard className="border-white/10 bg-[#12121f] p-8">
              <h2 className="mb-8 text-2xl font-bold text-foreground">
                DLP Trigger Thresholds
              </h2>
              <div className="space-y-8">
                <div className="border-b border-border/40 pb-8">
                  <label className="block">
                    <p className="mb-2 text-lg font-semibold text-foreground">
                      Bulk Copy Limit (MB)
                    </p>
                    <p className="mb-4 text-sm text-muted-foreground">
                      Trigger alert when user copies more than this amount.
                    </p>
                    <Input
                      type="number"
                      value={settings.dlpBulkLimit}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          dlpBulkLimit: parseInt(e.target.value),
                        })
                      }
                      className="max-w-xs border-white/10 bg-[#1e1e32] text-foreground"
                    />
                  </label>
                </div>

                <div className="border-b border-border/40 pb-8">
                  <label className="block">
                    <p className="mb-2 text-lg font-semibold text-foreground">
                      Compression Spike Threshold (%)
                    </p>
                    <p className="mb-4 text-sm text-muted-foreground">
                      Alert on compression tool usage exceeding this percentage.
                    </p>
                    <Input
                      type="number"
                      value={settings.compressionSpike}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          compressionSpike: parseInt(e.target.value),
                        })
                      }
                      className="max-w-xs border-white/10 bg-[#1e1e32] text-foreground"
                    />
                  </label>
                </div>

                <div>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-lg font-semibold text-foreground">
                        Detect Personal Domain Uploads
                      </h3>
                      <p className="mt-2 text-sm text-muted-foreground">
                        Flag uploads to personal email domains and cloud services.
                      </p>
                    </div>
                    <Switch
                      checked={settings.personalDomain}
                      onCheckedChange={(checked) =>
                        setSettings({
                          ...settings,
                          personalDomain: checked,
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            </GlassCard>
          </TabsContent>

          <TabsContent value="alerts" className="mt-6 space-y-6">
            <GlassCard className="border-white/10 bg-[#12121f] p-8">
              <h2 className="mb-8 text-2xl font-bold text-foreground">
                Alert Configuration
              </h2>
              <div className="space-y-8">
                <div className="border-b border-border/40 pb-8">
                  <label className="block">
                    <p className="mb-2 text-lg font-semibold text-foreground">
                      Alert Risk Score Threshold
                    </p>
                    <p className="mb-2 text-sm text-muted-foreground">
                      Create alert when ensemble score exceeds this value.
                    </p>
                    <p className="mb-4 text-xs text-[#888]">
                      Enter as percentage (0-100). Current system threshold: 70% (0.70)
                    </p>
                    <Input
                      type="number"
                      value={settings.scoreThreshold}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          scoreThreshold: parseInt(e.target.value),
                        })
                      }
                      className="max-w-xs border-white/10 bg-[#1e1e32] text-foreground"
                    />
                  </label>
                </div>

                <div>
                  <label className="block">
                    <p className="mb-2 text-lg font-semibold text-foreground">
                      Alert Deduplication Window
                    </p>
                    <p className="mb-4 text-sm text-muted-foreground">
                      Hours to group similar alerts for a single user.
                    </p>
                    <Input
                      type="number"
                      value={settings.dedupeWindow}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          dedupeWindow: parseInt(e.target.value),
                        })
                      }
                      className="max-w-xs border-white/10 bg-[#1e1e32] text-foreground"
                    />
                  </label>
                </div>
              </div>
            </GlassCard>
          </TabsContent>

          <TabsContent value="admin" className="mt-6 space-y-6">
            <GlassCard className="border-white/10 bg-[#12121f] p-8">
              <h2 className="mb-8 flex items-center gap-3 text-2xl font-bold text-foreground">
                <Shield className="h-6 w-6 text-[#1a9e6e]" />
                Admin Security Policies
              </h2>
              <div className="space-y-8">
                <div className="border-b border-border/40 pb-8">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-lg font-semibold text-foreground">
                        Reason-For-Access Required
                      </h3>
                      <p className="mt-2 text-sm text-muted-foreground">
                        Require documented reason when accessing redacted evidence.
                      </p>
                    </div>
                    <Switch
                      checked={settings.reasonRequired}
                      onCheckedChange={(checked) =>
                        setSettings({
                          ...settings,
                          reasonRequired: checked,
                        })
                      }
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-lg font-semibold text-foreground">
                        Two-Step Confirmation for Device Lock
                      </h3>
                      <p className="mt-2 text-sm text-muted-foreground">
                        Require second admin confirmation before locking employee device.
                      </p>
                    </div>
                    <Switch
                      checked={settings.twoStepConfirm}
                      onCheckedChange={(checked) =>
                        setSettings({
                          ...settings,
                          twoStepConfirm: checked,
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            </GlassCard>
          </TabsContent>
        </Tabs>

        <div className="flex justify-end gap-4">
          <Button
            variant="outline"
            className="border-border/40 bg-transparent text-foreground hover:bg-card/50"
          >
            Reset to Defaults
          </Button>
          <Button
            onClick={handleSave}
            className="bg-[linear-gradient(135deg,#1a9e6e,#0d7a54)] text-white hover:opacity-90"
          >
            <Save className="mr-2 h-4 w-4" />
            Save Settings
          </Button>
        </div>

        <GlassCard className="border-amber-500/30 bg-amber-500/10 p-6">
          <div className="flex gap-4">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div>
              <p className="mb-1 text-sm font-semibold text-amber-300">
                Configuration Notes
              </p>
              <p className="text-sm text-amber-200/80">
                All configuration changes are logged in the audit trail. Changes
                take effect immediately. Thresholds should be tuned based on your
                organization&apos;s baseline and threat model.
              </p>
            </div>
          </div>
        </GlassCard>
      </div>
    </AppShell>
  )
}
