'use client'

import React from 'react'
import { Link } from 'react-router-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard,
  Building2,
  FileText,
  LogOut,
  Menu,
  Search,
  Bell,
  User,
  Settings,
  BarChart3,
  ClipboardList,
  ShieldAlert,
  Bot,
} from 'lucide-react'
import { GlassCard } from './glass-card'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { SecurityLogo } from '@/components/security-logo'

interface AppShellProps {
  children: React.ReactNode
}


function prettifyAdminLabel(value: string) {
  return String(value || '')
    .replace(/[_.-]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ') || 'Admin View'
}

const navItems = [
  { icon: ShieldAlert, label: '⚔️ War Room', path: '/war-room', featured: true },
  { icon: LayoutDashboard, label: 'Overview', path: '/admin/app/overview' },
  { icon: BarChart3, label: 'Dashboard', path: '/admin/app/dashboard' },
  { icon: Building2, label: 'Departments', path: '/admin/app/departments' },
  { icon: FileText, label: 'Cases', path: '/admin/app/cases' },
  { icon: ClipboardList, label: 'Audit', path: '/admin/app/audit' },
  { icon: Settings, label: 'Settings', path: '/admin/app/settings' },
  { icon: User, label: 'Profile', path: '/admin/app/profile' },
]

export function AppShell({ children }: AppShellProps) {
  const pathname = useLocation().pathname
  const router = useNavigate()
  const [sidebarOpen, setSidebarOpen] = React.useState(true)
  const [adminLabel, setAdminLabel] = React.useState('Admin View')
  const authCheckedRef = React.useRef(false)

  React.useEffect(() => {
    if (authCheckedRef.current) return
    authCheckedRef.current = true
    const token = typeof window !== 'undefined' ? localStorage.getItem('adminToken') : null
    if (!token) {
      window.location.assign('/admin/login?from=main')
      return
    }
    const rawAdmin = typeof window !== 'undefined' ? localStorage.getItem('adminUser') : null
    if (rawAdmin) {
      try {
        const parsed = JSON.parse(rawAdmin)
        const username = parsed?.username || parsed?.email || 'Admin View'
        setAdminLabel(prettifyAdminLabel(String(username)))
      } catch {
        setAdminLabel(prettifyAdminLabel('Admin View'))
      }
    }
  }, [router])

  return (
    <div className="flex h-screen bg-background text-foreground">
      <aside
        className={cn(
          'glass border-r border-border/40 transition-all duration-300 flex flex-col overflow-hidden',
          sidebarOpen ? 'w-72' : 'w-0'
        )}
      >
        <div className="p-5 flex items-center gap-3 border-b border-border/40">
          <SecurityLogo className="w-10 h-10 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-white">AdminView</p>
            <p className="text-xs text-white/55">Security Console</p>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-2">
          {navItems.map((item) => {
            const isActive = pathname === item.path || (item.path === '/war-room' && (pathname === '/admin/app/dashboard' || pathname === '/admin/app/war-room'))
            return (
              <Link
                key={item.path}
                to={item.path}
                className={cn(
                  'nav-item flex items-center gap-3 w-full min-h-12 rounded-xl transition-all duration-200 border-l-2',
                  isActive
                    ? item.featured
                      ? 'active border-red-400 bg-[linear-gradient(135deg,rgba(239,68,68,0.18),rgba(124,45,18,0.12))] text-red-50 shadow-[0_12px_35px_rgba(127,29,29,0.24)]'
                      : 'active border-blue-500 bg-blue-500/10 text-blue-400'
                    : item.featured
                      ? 'border-red-500/20 bg-[linear-gradient(135deg,rgba(239,68,68,0.12),rgba(124,45,18,0.08))] text-red-100 shadow-[0_10px_30px_rgba(127,29,29,0.18)] hover:text-white hover:border-red-400/35'
                      : 'border-transparent text-white/55 hover:text-white hover:bg-white/5'
                )}
                title={item.label}
              >
                <item.icon className="h-5 w-5 shrink-0" />
                <span className="text-sm font-medium">{item.label}</span>
              </Link>
            )
          })}

          <div className="my-3 border-t border-white/8" />

          <Link
            to="/admin/app/ai-assistant"
            className={cn(
              'flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all border text-sm font-medium',
              pathname === '/admin/app/ai-assistant'
                ? 'bg-purple-500/15 border-purple-500/25 text-purple-300'
                : 'border-transparent text-purple-400 hover:text-purple-300 hover:bg-purple-500/10 hover:border-purple-500/20'
            )}
          >
            <Bot className="h-5 w-5 shrink-0" />
            <span>AI Assistant</span>
          </Link>
        </nav>

        <div className="p-4 border-t border-border/40">
          <button
            onClick={() => {
              localStorage.removeItem('adminToken')
              localStorage.removeItem('adminUser')
              window.location.assign('/admin/login?from=main')
            }}
            className="nav-item flex items-center gap-3 w-full min-h-12 rounded-xl border-l-2 border-transparent text-white/55 hover:text-white hover:bg-white/5"
            title="Logout"
          >
            <LogOut className="w-5 h-5 shrink-0" />
            <span className="text-sm font-medium">Logout</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="glass border-b border-border/40 h-16 flex items-center justify-between px-6">
          <div className="flex items-center gap-4 flex-1">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="hidden md:flex flex-1 max-w-md">
              <Input
                placeholder="Search cases, departments..."
                className="h-9 border-white/10 bg-white/[0.03] text-white placeholder:text-white/45 focus:border-blue-500"
                icon={<Search className="w-4 h-4" />}
              />
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden md:flex items-center gap-3">
              <GlassCard className="px-3 py-1.5 text-xs text-emerald-300">
                <span className="font-semibold">Live Monitoring</span>
              </GlassCard>
            </div>

            <button className="rounded-lg p-2 text-white/55 transition-colors hover:bg-white/5 hover:text-white">
              <Bell className="w-5 h-5" />
            </button>

            <GlassCard className="flex items-center gap-2 px-2 py-1.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-500/20 text-xs font-bold text-blue-300">
                {adminLabel.charAt(0).toUpperCase()}
              </div>
              <span className="hidden text-xs font-medium text-white sm:inline">{adminLabel}</span>
            </GlassCard>
          </div>
        </header>

        <main className="flex-1 overflow-auto p-6 animate-in fade-in duration-200">
          {children}
        </main>
      </div>
    </div>
  )
}
