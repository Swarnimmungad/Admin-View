'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { GlassCard } from '@/components/glass-card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { AlertCircle, Lock, Mail, User } from 'lucide-react'
import { adminApi } from '@/lib/api'
import { MAIN_WEBSITE_URL } from '@/lib/urls'

const DEPARTMENTS = [
  'IT Security',
  'Finance',
  'HR',
  'Marketing',
  'Sales',
  'Operations',
  'Development',
  'Admin',
  'Legal',
  'Support',
]

export default function AdminRegisterPage() {
  const router = useRouter()
  const [fromMain, setFromMain] = useState(false)
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState('')
  const [managedDepartments, setManagedDepartments] = useState<string[]>([])
  const gateCheckedRef = React.useRef(false)

  React.useEffect(() => {
    if (gateCheckedRef.current) return
    gateCheckedRef.current = true
    router.prefetch('/admin/login?from=main')

    const isFromMain =
      new URLSearchParams(window.location.search).get('from') === 'main'
    setFromMain(isFromMain)

    const token =
      typeof window !== 'undefined' ? localStorage.getItem('adminToken') : null
    if (token || isFromMain) return

    window.location.assign(MAIN_WEBSITE_URL)
  }, [router])

  const toggleDepartment = (department: string) => {
    setManagedDepartments((prev) =>
      prev.includes(department)
        ? prev.filter((item) => item !== department)
        : [...prev, department]
    )
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSuccess('')
    setLoading(true)
    try {
      const result = await adminApi.register({
        username: username.trim(),
        email: email.trim().toLowerCase(),
        password,
        role: 'admin',
        managedDepartments,
      })
      if (!result.success) {
        throw new Error(result.message || 'Registration failed')
      }
      setSuccess('Admin account created. You can now sign in.')
      setTimeout(
        () => router.replace(fromMain ? '/admin/login?from=main' : '/admin/login'),
        1000
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <GlassCard glow className="p-8">
          <h1 className="text-2xl font-bold text-foreground mb-2">Create Admin Account</h1>
          <p className="text-sm text-muted-foreground mb-6">Register a new admin for Admin View</p>
          <form onSubmit={onSubmit} className="space-y-4">
            {error ? (
              <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                <AlertCircle className="h-4 w-4" />
                {error}
              </div>
            ) : null}
            {success ? (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-300">
                {success}
              </div>
            ) : null}

            <div className="relative">
              <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" className="pl-9" />
            </div>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@company.com" className="pl-9" />
            </div>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (min 6 chars)" className="pl-9" />
            </div>

            <div className="rounded-lg border border-border/40 p-3">
              <p className="mb-2 text-sm font-semibold text-foreground">Departments handled</p>
              <div className="grid grid-cols-2 gap-2">
                {DEPARTMENTS.map((department) => {
                  const active = managedDepartments.includes(department)
                  return (
                    <button
                      key={department}
                      type="button"
                      onClick={() => toggleDepartment(department)}
                      className={`rounded-md border px-2 py-1 text-xs transition ${
                        active
                          ? 'border-primary/60 bg-primary/20 text-primary'
                          : 'border-border/40 bg-card/30 text-muted-foreground hover:border-primary/40 hover:text-foreground'
                      }`}
                    >
                      {department}
                    </button>
                  )
                })}
              </div>
            </div>

            <Button type="submit" disabled={loading} className="w-full">
              {loading ? 'Creating account...' : 'Register'}
            </Button>
          </form>
          <p className="mt-5 text-center text-xs text-muted-foreground">
            Already have an account?{' '}
            <Link
              href={fromMain ? '/admin/login?from=main' : '/admin/login'}
              className="text-primary hover:underline"
            >
              Sign in
            </Link>
          </p>
        </GlassCard>
      </div>
    </div>
  )
}
