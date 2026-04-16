'use client'

import React from 'react'
import { User, Save, LogOut, KeyRound, ShieldCheck, Sparkles, Clock3, BriefcaseBusiness } from 'lucide-react'
import { AppShell } from '@/components/app-shell'
import { GlassCard } from '@/components/glass-card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { adminApi } from '@/lib/api'

const decodeAdminToken = () => {
  try {
    const token = localStorage.getItem('adminToken')
    if (!token) return null
    const payload = JSON.parse(atob(token.split('.')[1]))
    return payload
  } catch {
    return null
  }
}

export default function AdminProfilePage() {
  const [loading, setLoading] = React.useState(true)
  const [profile, setProfile] = React.useState<any>(null)
  const [systemStats, setSystemStats] = React.useState<any>(null)
  const [workspace, setWorkspace] = React.useState<any>(null)
  const [workspaceEmployeeCount, setWorkspaceEmployeeCount] = React.useState(0)
  const [displayName, setDisplayName] = React.useState('')
  const [currentPassword, setCurrentPassword] = React.useState('')
  const [newPassword, setNewPassword] = React.useState('')
  const [message, setMessage] = React.useState('')
  const [error, setError] = React.useState('')

  React.useEffect(() => {
    let cancelled = false
    const fallback = decodeAdminToken()

    Promise.allSettled([
      adminApi.adminProfile(),
      adminApi.systemStats(),
      adminApi.workspacesMine(),
      adminApi.employees({ limit: 200 }),
    ]).then(([profileRes, statsRes, workspaceRes, employeeRes]) => {
      if (cancelled) return
      if (profileRes.status === 'fulfilled') {
        setProfile(profileRes.value.admin)
        setDisplayName(
          profileRes.value.admin?.username || profileRes.value.admin?.email || ''
        )
      } else if (fallback) {
        setProfile(fallback)
        setDisplayName(fallback?.username || fallback?.name || fallback?.email || '')
      }

      if (statsRes.status === 'fulfilled') {
        setSystemStats(statsRes.value.stats)
      }

      if (workspaceRes.status === 'fulfilled') {
        const workspaces = workspaceRes.value.workspaces || []
        setWorkspace(workspaces[0] || null)
      }

      if (employeeRes.status === 'fulfilled') {
        setWorkspaceEmployeeCount(Number(employeeRes.value.total || (employeeRes.value.employees || []).length || 0))
      }

      setLoading(false)
    })

    return () => {
      cancelled = true
    }
  }, [])

  const flash = (nextMessage: string, nextError = '') => {
    setMessage(nextMessage)
    setError(nextError)
    window.setTimeout(() => {
      setMessage('')
      setError('')
    }, 3000)
  }

  const handleSaveProfile = async () => {
    try {
      const res = await adminApi.updateAdminProfile({ username: displayName })
      setProfile(res.admin)
      localStorage.setItem(
        'adminUser',
        JSON.stringify({
          ...(JSON.parse(localStorage.getItem('adminUser') || '{}')),
          username: res.admin?.username,
          email: res.admin?.email,
          role: res.admin?.role,
        })
      )
      flash('Profile updated successfully')
    } catch (err) {
      flash('', err instanceof Error ? err.message : 'Failed to update profile')
    }
  }

  const handleChangePassword = async () => {
    if (!currentPassword || !newPassword) {
      flash('', 'Enter both current and new password.')
      return
    }
    try {
      await adminApi.changeAdminPassword({ currentPassword, newPassword })
      setCurrentPassword('')
      setNewPassword('')
      flash('Password changed successfully')
    } catch (err) {
      flash('', err instanceof Error ? err.message : 'Failed to change password')
    }
  }

  const handleLogout = () => {
    localStorage.removeItem('adminToken')
    localStorage.removeItem('adminUser')
    window.location.assign('/admin/login?from=main')
  }

  const prettifyAdminName = React.useCallback((value?: string | null) => {
    if (!value) return ''
    const cleaned = value
      .replace(/@.*$/, '')
      .replace(/[._-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()

    if (!cleaned) return ''

    const lower = cleaned.toLowerCase()
    if (lower === 'admin' && profile?.email) {
      const emailPrefix = profile.email.split('@')[0] || ''
      const inferred = emailPrefix.match(/^[A-Za-z]+/)?.[0] || emailPrefix
      return inferred
        ? inferred.charAt(0).toUpperCase() + inferred.slice(1).toLowerCase()
        : 'Admin'
    }

    return cleaned
      .split(' ')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
      .join(' ')
  }, [profile?.email])

  const adminName =
    prettifyAdminName(profile?.username) ||
    prettifyAdminName(displayName) ||
    prettifyAdminName(profile?.email?.split('@')[0]) ||
    'Admin'
  const formattedRole = prettifyAdminName(profile?.role) || 'Administrator'
  const workspaceDisplayName = React.useMemo(() => {
    const rawWorkspaceName = workspace?.name?.trim()
    if (rawWorkspaceName) {
      if (rawWorkspaceName.toLowerCase() === "admin's workspace") {
        return `${adminName}'s Workspace`
      }
      return rawWorkspaceName
    }
    return `${adminName}'s Workspace`
  }, [workspace?.name, adminName])

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl space-y-6">
        <GlassCard className="relative overflow-hidden border-white/10 bg-[radial-gradient(circle_at_top_left,rgba(79,142,247,0.22),transparent_32%),radial-gradient(circle_at_top_right,rgba(26,158,110,0.12),transparent_28%),linear-gradient(180deg,rgba(18,18,31,0.98),rgba(12,12,20,0.98))] p-7 md:p-8">
          <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(120deg,transparent,rgba(255,255,255,0.03),transparent)]" />
          <div className="relative flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#4f8ef7]/20 bg-[#4f8ef7]/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.24em] text-[#9bc2ff]">
                <ShieldCheck className="h-3.5 w-3.5" />
                Operator Identity
              </div>
              <div>
                <h1 className="flex items-center gap-3 text-4xl font-bold text-foreground md:text-5xl">
                  <User className="h-8 w-8 text-primary" />
                  Admin Profile
                </h1>
                <p className="mt-3 max-w-2xl text-base leading-7 text-[#aeb5d6]">
                  Manage your operator identity, workspace access, and the session controls that keep Admin View moving cleanly.
                </p>
              </div>
            </div>

            <div className="grid min-w-[240px] gap-3 sm:grid-cols-2 md:grid-cols-1">
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 backdrop-blur-sm">
                <p className="text-[11px] uppercase tracking-[0.22em] text-white/45">Workspace Reach</p>
                <p className="mt-2 text-2xl font-semibold text-white">
                  {systemStats?.totalEmployees ?? workspaceEmployeeCount ?? '--'}
                </p>
                <p className="mt-1 text-sm text-white/55">Employees under current watch</p>
              </div>
              <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.08] px-4 py-3 backdrop-blur-sm">
                <p className="text-[11px] uppercase tracking-[0.22em] text-emerald-200/70">Operator Status</p>
                <p className="mt-2 inline-flex items-center gap-2 text-sm font-semibold text-emerald-300">
                  <Sparkles className="h-4 w-4" />
                  Active session
                </p>
                <p className="mt-1 text-sm text-emerald-100/55">Profile ready for live response work</p>
              </div>
            </div>
          </div>
        </GlassCard>

        {message ? (
          <GlassCard className="border-[#1a9e6e]/30 bg-[#1a9e6e]/10 p-4 text-sm text-[#8ee0ba]">
            {message}
          </GlassCard>
        ) : null}
        {error ? (
          <GlassCard className="border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
            {error}
          </GlassCard>
        ) : null}

        {loading ? (
          <GlassCard className="p-6 text-sm text-muted-foreground">
            Loading admin profile...
          </GlassCard>
        ) : (
          <>
            <GlassCard className="overflow-hidden border-white/10 bg-[linear-gradient(180deg,rgba(24,24,38,0.98),rgba(16,16,27,0.98))] p-6 md:p-7">
              <div className="flex flex-col gap-6 xl:flex-row xl:items-center xl:justify-between">
                <div className="flex flex-col gap-5 md:flex-row md:items-center">
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-[28px] border border-[#4f8ef7]/25 bg-[linear-gradient(160deg,rgba(79,142,247,0.35),rgba(51,95,203,0.14))] text-3xl font-bold text-[#a7c7ff] shadow-[0_18px_45px_rgba(32,74,164,0.28)]">
                    {(displayName || profile?.username || profile?.email || 'A')
                      .charAt(0)
                      .toUpperCase()}
                  </div>
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <p className="text-xs uppercase tracking-[0.18em] text-white/40">
                        Operator profile
                      </p>
                      <p className="text-3xl font-semibold text-foreground">
                        {adminName}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-sm text-[#c6cbe6]">
                      <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5">
                        {profile?.email || 'admin@company.com'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-3 text-sm text-[#9ca4c8]">
                      <span>
                        Member since:{' '}
                        <span className="text-white/85">
                          {profile?.createdAt
                            ? new Date(profile.createdAt).toLocaleDateString()
                            : 'Unknown'}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 xl:min-w-[340px]">
                  <div className="rounded-3xl border border-white/8 bg-white/[0.04] px-5 py-4">
                    <p className="text-[11px] uppercase tracking-[0.18em] text-white/40">
                      Access Role
                    </p>
                    <p className="mt-2 text-lg font-semibold text-white">
                      {formattedRole}
                    </p>
                    <p className="mt-1 text-sm text-white/45">
                      Active permissions for operator actions
                    </p>
                  </div>
                  <div className="rounded-3xl border border-emerald-500/20 bg-emerald-500/[0.08] px-5 py-4">
                    <p className="text-[11px] uppercase tracking-[0.18em] text-emerald-200/70">
                      Login Status
                    </p>
                    <p className="mt-2 inline-flex items-center gap-2 text-lg font-semibold text-emerald-300">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_14px_rgba(52,211,153,0.8)]" />
                      Online
                    </p>
                    <p className="mt-1 text-sm text-emerald-100/55">
                      Session authenticated and ready
                    </p>
                  </div>
                </div>
              </div>
            </GlassCard>

            <GlassCard className="overflow-hidden border border-white/8 bg-[radial-gradient(circle_at_right,rgba(26,158,110,0.16),transparent_26%),linear-gradient(180deg,rgba(26,26,38,0.98),rgba(17,17,29,0.98))] rounded-[28px] p-6">
              <div className="mb-5 flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-300">
                  <BriefcaseBusiness className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-medium uppercase tracking-[0.24em] text-white/55">Your Workspace</h3>
                  <p className="mt-1 text-sm text-white/45">Your primary command surface for employee monitoring.</p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-2xl font-semibold text-white">{workspaceDisplayName}</p>
                  <p className="mt-2 text-sm text-white/50">
                    {workspaceEmployeeCount} employees monitored
                  </p>
                </div>
                <span className="rounded-full border border-green-500/20 bg-green-500/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-green-300">
                  Primary Admin
                </span>
              </div>
            </GlassCard>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <GlassCard className="border-white/10 bg-[linear-gradient(180deg,rgba(18,18,31,0.98),rgba(13,13,22,0.98))] p-6">
                <p className="text-xs uppercase tracking-[0.18em] text-[#888]">
                  Employees Monitored
                </p>
                <p className="mt-3 text-3xl font-bold text-foreground">
                  {systemStats?.totalEmployees ?? workspaceEmployeeCount ?? '--'}
                </p>
                <p className="mt-2 text-sm text-white/45">Current surveillance footprint across your workspace.</p>
              </GlassCard>
              <GlassCard className="border-white/10 bg-[linear-gradient(180deg,rgba(18,18,31,0.98),rgba(13,13,22,0.98))] p-6">
                <p className="text-xs uppercase tracking-[0.18em] text-[#888]">
                  Alerts Triggered
                </p>
                <p className="mt-3 text-3xl font-bold text-foreground">
                  {systemStats?.totalAlerts ?? '--'}
                </p>
                <p className="mt-2 text-sm text-white/45">System alerts and escalations surfaced to the dashboard.</p>
              </GlassCard>
              <GlassCard className="border-white/10 bg-[linear-gradient(180deg,rgba(18,18,31,0.98),rgba(13,13,22,0.98))] p-6">
                <p className="text-xs uppercase tracking-[0.18em] text-[#888]">
                  Actions Today
                </p>
                <p className="mt-3 text-3xl font-bold text-foreground">
                  {profile?.systemStats?.sessionsToday ?? '--'}
                </p>
                <p className="mt-2 text-sm text-white/45">Operator actions recorded in the current working cycle.</p>
              </GlassCard>
            </div>

            <GlassCard className="border-white/10 bg-[linear-gradient(180deg,rgba(18,18,31,0.98),rgba(13,13,22,0.98))] p-6 md:p-7">
              <div className="mb-6 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-semibold text-foreground">
                    Account Settings
                  </h2>
                  <p className="mt-1 text-sm text-white/45">
                    Refresh your identity details and credential access without leaving the console.
                  </p>
                </div>
                <div className="rounded-2xl border border-[#4f8ef7]/20 bg-[#4f8ef7]/10 px-3 py-2 text-sm text-[#a7c7ff]">
                  Secure edit
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_auto] lg:items-end">
                <div>
                  <p className="mb-2 text-sm text-muted-foreground">Display Name</p>
                  <Input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="border-white/10 bg-[#1a1a26] text-white"
                  />
                </div>
                <Button
                  onClick={handleSaveProfile}
                  className="btn-primary bg-[linear-gradient(135deg,#4f8ef7,#335fcb)] text-white hover:opacity-90"
                >
                  <Save className="mr-2 h-4 w-4" />
                  Save
                </Button>
              </div>
              <div className="mt-4">
                <p className="mb-2 text-sm text-muted-foreground">Email</p>
                <Input
                  value={profile?.email || ''}
                  readOnly
                  className="border-white/10 bg-[#1a1a26] text-white opacity-80"
                />
              </div>
              <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div>
                  <p className="mb-2 text-sm text-muted-foreground">Current Password</p>
                  <Input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="border-white/10 bg-[#1a1a26] text-white"
                  />
                </div>
                <div>
                  <p className="mb-2 text-sm text-muted-foreground">New Password</p>
                  <Input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="border-white/10 bg-[#1a1a26] text-white"
                  />
                </div>
              </div>
              <Button
                onClick={handleChangePassword}
                variant="outline"
                className="mt-4 border-blue-500/30 bg-blue-500/10 text-blue-200 hover:bg-blue-500/20"
              >
                <KeyRound className="mr-2 h-4 w-4" />
                Change Password
              </Button>
            </GlassCard>

            <GlassCard className="border-white/10 bg-[radial-gradient(circle_at_top_right,rgba(79,142,247,0.16),transparent_24%),linear-gradient(180deg,rgba(18,18,31,0.98),rgba(13,13,22,0.98))] p-6 md:p-7">
              <div className="mb-5 flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-[#9bc2ff]">
                  <Clock3 className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-xl font-semibold text-foreground">
                    Session Info
                  </h2>
                  <p className="mt-1 text-sm text-white/45">
                    Quick visibility into your current operator session.
                  </p>
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-white/8 bg-white/[0.04] p-4 text-sm text-muted-foreground">
                  <p className="text-[11px] uppercase tracking-[0.2em] text-white/40">Logged in since</p>
                  <p className="mt-2 text-base font-medium text-foreground">
                    Logged in since:{' '}
                    {profile?.lastLogin
                      ? new Date(profile.lastLogin).toLocaleString()
                      : 'Unknown'}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/8 bg-white/[0.04] p-4 text-sm text-muted-foreground">
                  <p className="text-[11px] uppercase tracking-[0.2em] text-white/40">Last platform activity</p>
                  <p className="mt-2 text-base font-medium text-foreground">
                    {systemStats?.lastSyncTime
                      ? new Date(systemStats.lastSyncTime).toLocaleString()
                      : 'Unknown'}
                  </p>
                </div>
              </div>
              <Button
                onClick={handleLogout}
                variant="outline"
                className="mt-4 border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20"
              >
                <LogOut className="mr-2 h-4 w-4" />
                Sign Out
              </Button>
            </GlassCard>
          </>
        )}
      </div>
    </AppShell>
  )
}
