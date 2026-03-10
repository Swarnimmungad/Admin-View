'use client'

import React from 'react'
import AIAssistant from './AIAssistant'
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
} from 'lucide-react'
import { GlassCard } from './glass-card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { MAIN_WEBSITE_URL } from '@/lib/urls'
import { SecurityLogo } from '@/components/security-logo'

interface AppShellProps {
  children: React.ReactNode
}

const navItems = [
  { icon: LayoutDashboard, label: 'Dashboard', path: '/admin/app/dashboard' },
  { icon: Building2, label: 'Departments', path: '/admin/app/departments' },
  { icon: FileText, label: 'Cases', path: '/admin/app/cases' },
  { icon: BarChart3, label: 'Audit', path: '/admin/app/audit' },
  { icon: Settings, label: 'Settings', path: '/admin/app/settings' },
  { icon: User, label: 'Profile', path: '/admin/app/profile' },
]

export function AppShell({ children }: AppShellProps) {
  const pathname = useLocation().pathname
  const router = useNavigate()
  const [sidebarOpen, setSidebarOpen] = React.useState(true)
  const [adminLabel, setAdminLabel] = React.useState('Admin View')
  const [chatOpen, setChatOpen] = React.useState(false)
  const authCheckedRef = React.useRef(false)

  React.useEffect(() => {
    if (authCheckedRef.current) return
    authCheckedRef.current = true
    const token = typeof window !== 'undefined' ? localStorage.getItem('adminToken') : null
    if (!token) {
      window.location.assign(MAIN_WEBSITE_URL)
      return
    }
    const rawAdmin = typeof window !== 'undefined' ? localStorage.getItem('adminUser') : null
    if (rawAdmin) {
      try {
        const parsed = JSON.parse(rawAdmin)
        const username = parsed?.username || parsed?.email || 'Admin View'
        setAdminLabel(String(username))
      } catch {
        setAdminLabel('Admin View')
      }
    }
  }, [router])

  return (
    <div className="flex h-screen bg-background">
      {/* Sidebar */}
      <aside
        className={cn(
          'glass border-r border-border/40 transition-all duration-300 flex flex-col',
          sidebarOpen ? 'w-20' : 'w-0'
        )}
      >
        <div className="p-4 flex items-center justify-center border-b border-border/40">
          <SecurityLogo className="w-10 h-10" />
        </div>

        <nav className="flex-1 p-4 space-y-2">
          {navItems.map((item) => {
            const isActive = pathname === item.path
            return (
              <Link
                key={item.path}
                to={item.path}
                className={cn(
                  'flex items-center justify-center w-full h-12 rounded-xl transition-all duration-200',
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/25'
                    : 'text-muted-foreground hover:bg-card/50 hover:text-foreground'
                )}
                title={item.label}
              >
                <item.icon className="w-5 h-5" />
              </Link>
            )
          })}
        </nav>

        <div className="p-4 border-t border-border/40">
          <button
            onClick={() => {
              localStorage.removeItem('adminToken')
              localStorage.removeItem('adminUser')
              window.location.assign(MAIN_WEBSITE_URL)
            }}
            className="flex items-center justify-center w-full h-12 rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-all duration-200"
            title="Logout"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Topbar */}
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
                className="bg-card/50 border-border/40 text-foreground placeholder:text-muted-foreground focus:border-primary h-9"
                icon={<Search className="w-4 h-4" />}
              />
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden md:flex items-center gap-3">
              <GlassCard className="px-3 py-1.5 text-xs text-green-300">
                <span className="font-semibold">Live Monitoring</span>
              </GlassCard>
            </div>

            <button className="p-2 hover:bg-card/50 rounded-lg transition-colors text-muted-foreground hover:text-foreground">
              <Bell className="w-5 h-5" />
            </button>

            <GlassCard className="flex items-center gap-2 px-2 py-1.5">
              <div className="w-7 h-7 rounded-full bg-primary/30 flex items-center justify-center text-primary text-xs font-bold">
                {adminLabel.charAt(0).toUpperCase()}
              </div>
              <span className="text-xs font-medium hidden sm:inline">{adminLabel}</span>
            </GlassCard>
          </div>
        </header>

        {/* Content Area */}
        <main className="flex-1 overflow-auto p-6">
          {children}
        </main>
      </div>

      <button
        className="ai-chat-fab"
        onClick={() => setChatOpen(!chatOpen)}
        title="AI Assistant - Powered by Groq"
      >
        {chatOpen ? '✕' : '🤖'}
      </button>

      {chatOpen && (
        <div className="ai-chat-drawer">
          <AIAssistant onClose={() => setChatOpen(false)} />
        </div>
      )}
    </div>
  )
}


