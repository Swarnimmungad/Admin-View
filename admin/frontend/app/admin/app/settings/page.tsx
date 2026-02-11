'use client'

import React, { useState } from 'react'
import { AppShell } from '@/components/app-shell'
import { GlassCard } from '@/components/glass-card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Settings, Shield, AlertCircle, Save } from 'lucide-react'
import { adminApi } from '@/lib/api'

export default function SettingsPage() {
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [rawConfig, setRawConfig] = useState<any>(null)
  const [ocrKeywordsText, setOcrKeywordsText] = useState("")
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
        setOcrKeywordsText((cfg?.evidence?.ocr_triggers || []).join("\n"))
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
            .split("\n")
            .map((word) => word.trim())
            .filter(Boolean),
        },
        dlp: {
          ...(rawConfig?.dlp || {}),
          bulk_copy_threshold_mb: settings.dlpBulkLimit,
          compression_spike_threshold: settings.compressionSpike,
          personal_domains_denylist: settings.personalDomain
            ? (rawConfig?.dlp?.personal_domains_denylist || ['gmail.com', 'drive.google.com', 'dropbox.com'])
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
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Header */}
        <div>
          <h1 className="text-4xl font-bold text-foreground flex items-center gap-3">
            <Settings className="w-8 h-8 text-primary" />
            System Configuration
          </h1>
          <p className="text-muted-foreground mt-2">
            Manage Admin View detection rules, thresholds, and administrative policies
          </p>
        </div>

        {/* Save Status */}
        {saveStatus !== 'idle' && (
          <GlassCard
            className={`p-4 text-sm ${
              saveStatus === 'saved'
                ? 'bg-green-500/10 border-green-500/30 text-green-300'
                : 'bg-blue-500/10 border-blue-500/30 text-blue-300'
            }`}
          >
            {saveStatus === 'saving' ? 'Saving...' : 'Settings saved successfully'}
          </GlassCard>
        )}

        {loading ? (
          <GlassCard className="p-6 text-sm text-muted-foreground">Loading settings...</GlassCard>
        ) : null}
        {error ? (
          <GlassCard className="p-6 text-sm text-red-300 border-red-500/30 bg-red-500/10">{error}</GlassCard>
        ) : null}

        <Tabs defaultValue="evidence" className="w-full">
          <TabsList className="glass border border-border/40 bg-card/50 p-1">
            <TabsTrigger value="evidence">Evidence</TabsTrigger>
            <TabsTrigger value="dlp">DLP Thresholds</TabsTrigger>
            <TabsTrigger value="alerts">Alerts</TabsTrigger>
            <TabsTrigger value="admin">Admin Actions</TabsTrigger>
          </TabsList>

          {/* Evidence Settings */}
          <TabsContent value="evidence" className="space-y-6 mt-6">
            <GlassCard className="p-8">
              <h2 className="text-2xl font-bold text-foreground mb-8 flex items-center gap-3">
                <Shield className="w-6 h-6 text-primary" />
                Evidence Configuration
              </h2>

              <div className="space-y-8">
                {/* Event Triggering */}
                <div className="border-b border-border/40 pb-8">
                  <div className="flex items-start justify-between mb-4">
                    <div>
                      <h3 className="text-lg font-semibold text-foreground">
                        Event-Triggered Thumbnails
                      </h3>
                      <p className="text-sm text-muted-foreground mt-2">
                        Automatically generate evidence thumbnails on alert
                        generation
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

                {/* Max Per Incident */}
                <div className="border-b border-border/40 pb-8">
                  <label className="block mb-4">
                    <p className="text-lg font-semibold text-foreground mb-2">
                      Max Evidence Per Incident
                    </p>
                    <p className="text-sm text-muted-foreground mb-4">
                      Maximum number of evidence items to collect per incident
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
                      className="w-full max-w-xs bg-card/50 border-border/40 text-foreground"
                    />
                  </label>
                </div>

                {/* OCR Keywords */}
                <div className="border-b border-border/40 pb-8">
                  <p className="text-lg font-semibold text-foreground mb-4">
                    OCR Keywords List
                  </p>
                  <textarea
                    className="w-full h-24 bg-card/50 border border-border/40 rounded-lg p-3 text-foreground text-sm placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                    placeholder="Add keywords (one per line) for OCR detection..."
                    value={ocrKeywordsText}
                    onChange={(e) => setOcrKeywordsText(e.target.value)}
                  />
                </div>

                {/* Retention Days */}
                <div>
                  <label className="block">
                    <p className="text-lg font-semibold text-foreground mb-2">
                      Evidence Retention Period
                    </p>
                    <p className="text-sm text-muted-foreground mb-4">
                      Number of days to retain evidence before deletion
                    </p>
                    <div className="flex items-center gap-4">
                      <Input
                        type="number"
                        value={retentionDays}
                        onChange={(e) => setRetentionDays(parseInt(e.target.value || "0", 10))}
                        className="w-full max-w-xs bg-card/50 border-border/40 text-foreground"
                      />
                      <span className="text-sm text-muted-foreground">days</span>
                    </div>
                  </label>
                </div>
              </div>
            </GlassCard>
          </TabsContent>

          {/* DLP Settings */}
          <TabsContent value="dlp" className="space-y-6 mt-6">
            <GlassCard className="p-8">
              <h2 className="text-2xl font-bold text-foreground mb-8">
                DLP Trigger Thresholds
              </h2>

              <div className="space-y-8">
                {/* Bulk Copy Limit */}
                <div className="border-b border-border/40 pb-8">
                  <label className="block">
                    <p className="text-lg font-semibold text-foreground mb-2">
                      Bulk Copy Limit (MB)
                    </p>
                    <p className="text-sm text-muted-foreground mb-4">
                      Trigger alert when user copies more than this amount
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
                      className="w-full max-w-xs bg-card/50 border-border/40 text-foreground"
                    />
                  </label>
                </div>

                {/* Compression Spike */}
                <div className="border-b border-border/40 pb-8">
                  <label className="block">
                    <p className="text-lg font-semibold text-foreground mb-2">
                      Compression Spike Threshold (%)
                    </p>
                    <p className="text-sm text-muted-foreground mb-4">
                      Alert on compression tool usage exceeding this percentage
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
                      className="w-full max-w-xs bg-card/50 border-border/40 text-foreground"
                    />
                  </label>
                </div>

                {/* Personal Domain Upload */}
                <div>
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-lg font-semibold text-foreground">
                        Detect Personal Domain Uploads
                      </h3>
                      <p className="text-sm text-muted-foreground mt-2">
                        Flag uploads to personal email domains and cloud
                        services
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

          {/* Alert Settings */}
          <TabsContent value="alerts" className="space-y-6 mt-6">
            <GlassCard className="p-8">
              <h2 className="text-2xl font-bold text-foreground mb-8">
                Alert Configuration
              </h2>

              <div className="space-y-8">
                {/* Risk Score Threshold */}
                <div className="border-b border-border/40 pb-8">
                  <label className="block">
                    <p className="text-lg font-semibold text-foreground mb-2">
                      Alert Risk Score Threshold
                    </p>
                    <p className="text-sm text-muted-foreground mb-4">
                      Create alert when ensemble score exceeds this value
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
                      className="w-full max-w-xs bg-card/50 border-border/40 text-foreground"
                    />
                  </label>
                </div>

                {/* Dedupe Window */}
                <div>
                  <label className="block">
                    <p className="text-lg font-semibold text-foreground mb-2">
                      Alert Deduplication Window
                    </p>
                    <p className="text-sm text-muted-foreground mb-4">
                      Hours to group similar alerts for a single user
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
                      className="w-full max-w-xs bg-card/50 border-border/40 text-foreground"
                    />
                  </label>
                </div>
              </div>
            </GlassCard>
          </TabsContent>

          {/* Admin Settings */}
          <TabsContent value="admin" className="space-y-6 mt-6">
            <GlassCard className="p-8">
              <h2 className="text-2xl font-bold text-foreground mb-8 flex items-center gap-3">
                <Shield className="w-6 h-6 text-primary" />
                Admin Security Policies
              </h2>

              <div className="space-y-8">
                {/* Reason For Access */}
                <div className="border-b border-border/40 pb-8">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-lg font-semibold text-foreground">
                        Reason-For-Access Required
                      </h3>
                      <p className="text-sm text-muted-foreground mt-2">
                        Require documented reason when accessing redacted evidence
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

                {/* Two Step Confirm */}
                <div>
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-lg font-semibold text-foreground">
                        Two-Step Confirmation for Device Lock
                      </h3>
                      <p className="text-sm text-muted-foreground mt-2">
                        Require second admin confirmation before locking employee
                        device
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

        {/* Save Button */}
        <div className="flex justify-end gap-4">
          <Button
            variant="outline"
            className="border-border/40 text-foreground hover:bg-card/50 bg-transparent"
          >
            Reset to Defaults
          </Button>
          <Button
            onClick={handleSave}
            className="bg-primary hover:bg-primary/90 text-primary-foreground flex items-center gap-2"
          >
            <Save className="w-4 h-4" />
            Save Settings
          </Button>
        </div>

        {/* Info Box */}
        <GlassCard className="p-6 bg-blue-500/10 border-blue-500/30">
          <div className="flex gap-4">
            <AlertCircle className="w-5 h-5 text-blue-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-blue-300 mb-1">
                Configuration Notes
              </p>
              <p className="text-sm text-blue-200/80">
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
