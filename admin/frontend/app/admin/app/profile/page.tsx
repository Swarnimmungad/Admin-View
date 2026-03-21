'use client'

import React from 'react'
import { User, Save, LogOut, KeyRound, BriefcaseBusiness } from 'lucide-react'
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

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h1 className="flex items-center gap-3 text-4xl font-bold text-foreground">
            <User className="h-8 w-8 text-primary" />
            Admin Profile
          </h1>
          <p className="mt-2 text-muted-foreground">
            Manage your operator profile, account settings, and current session.
          </p>
        </div>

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
            <GlassCard className="border-white/10 bg-[#12121f] p-6">
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div className="flex items-center gap-4">
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-500/20 text-2xl font-bold text-blue-300">
                    {(displayName || profile?.username || profile?.email || 'A')
                      .charAt(0)
                      .toUpperCase()}
                  </div>
                  <div>
                    <p className="text-2xl font-semibold text-foreground">
                      {profile?.username || displayName || 'Admin'}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {profile?.email || 'admin@company.com'}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Role: {profile?.role || 'Administrator'}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Member since:{' '}
                      {profile?.createdAt
                        ? new Date(profile.createdAt).toLocaleDateString()
                        : 'Unknown'}
                    </p>
                  </div>
                </div>
              </div>
            </GlassCard>

            <GlassCard className="bg-[#1a1a26] border border-white/8 rounded-xl p-5">
              <h3 className="mb-3 text-sm font-medium uppercase tracking-wider text-white/60">Your Workspace</h3>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="font-semibold text-white">{workspace?.name || 'Workspace not assigned yet'}</p>
                  <p className="mt-0.5 text-xs text-white/40">
                    {workspaceEmployeeCount} employees monitored
                  </p>
                </div>
                <span className="rounded-full border border-green-500/20 bg-green-500/10 px-2 py-1 text-xs text-green-400">
                  Primary Admin
                </span>
              </div>
            </GlassCard>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <GlassCard className="border-white/10 bg-[#12121f] p-6">
                <p className="text-xs uppercase tracking-[0.08em] text-[#888]">
                  Employees Monitored
                </p>
                <p className="mt-3 text-3xl font-bold text-foreground">
                  {systemStats?.totalEmployees ?? workspaceEmployeeCount ?? '--'}
                </p>
              </GlassCard>
              <GlassCard className="border-white/10 bg-[#12121f] p-6">
                <p className="text-xs uppercase tracking-[0.08em] text-[#888]">
                  Alerts Triggered
                </p>
                <p className="mt-3 text-3xl font-bold text-foreground">
                  {systemStats?.totalAlerts ?? '--'}
                </p>
              </GlassCard>
              <GlassCard className="border-white/10 bg-[#12121f] p-6">
                <p className="text-xs uppercase tracking-[0.08em] text-[#888]">
                  Actions Today
                </p>
                <p className="mt-3 text-3xl font-bold text-foreground">
                  {profile?.systemStats?.sessionsToday ?? '--'}
                </p>
              </GlassCard>
            </div>

            <GlassCard className="border-white/10 bg-[#12121f] p-6">
              <h2 className="mb-5 text-xl font-semibold text-foreground">
                Account Settings
              </h2>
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

            <GlassCard className="border-white/10 bg-[#12121f] p-6">
              <h2 className="mb-4 text-xl font-semibold text-foreground">
                Session Info
              </h2>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  Logged in since:{' '}
                  <span className="text-foreground">
                    {profile?.lastLogin
                      ? new Date(profile.lastLogin).toLocaleString()
                      : 'Unknown'}
                  </span>
                </p>
                <p>
                  Last activity:{' '}
                  <span className="text-foreground">
                    {systemStats?.lastSyncTime
                      ? new Date(systemStats.lastSyncTime).toLocaleString()
                      : 'Unknown'}
                  </span>
                </p>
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
