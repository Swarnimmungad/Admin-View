'use client'

import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Link } from 'react-router-dom'
import { GlassCard } from '@/components/glass-card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Lock, Mail, AlertCircle } from 'lucide-react'
import { adminApi } from '@/lib/api'
import { MAIN_WEBSITE_URL } from '@/lib/urls'
import { SecurityLogo } from '@/components/security-logo'

export default function LoginPage() {
  const router = useNavigate()
  const [fromMain, setFromMain] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const gateCheckedRef = React.useRef(false)

  React.useEffect(() => {
    if (gateCheckedRef.current) return
    gateCheckedRef.current = true
    
    const isFromMain =
      new URLSearchParams(window.location.search).get('from') === 'main'
    setFromMain(isFromMain)

    const token =
      typeof window !== 'undefined' ? localStorage.getItem('adminToken') : null
    if (token || isFromMain) return

    window.location.assign(MAIN_WEBSITE_URL)
  }, [router])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setIsLoading(true)

    try {
      const result = await adminApi.login(email.trim().toLowerCase(), password)
      if (!result.success || !result.token) {
        throw new Error('Login failed')
      }
      localStorage.setItem('adminToken', result.token)
      localStorage.setItem('adminUser', JSON.stringify(result.admin || {}))
      router('/admin/app/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/20 mb-4">
            <SecurityLogo className="w-10 h-10" />
          </div>
          <h1 className="text-3xl font-bold text-foreground">Admin View</h1>
          <p className="text-muted-foreground mt-2">
            Security Operations Console
          </p>
        </div>

        <GlassCard glow className="p-8">
          <form onSubmit={handleSubmit} className="space-y-6">
            {error && (
              <div className="flex items-center gap-3 p-4 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive">
                <AlertCircle className="w-5 h-5 flex-shrink-0" />
                <p className="text-sm font-medium">{error}</p>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium mb-2 text-foreground">
                Email Address
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                <Input
                  type="email"
                  placeholder="admin@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="pl-10 bg-card/50 border-border/40 text-foreground placeholder:text-muted-foreground focus:border-primary"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium mb-2 text-foreground">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                <Input
                  type="password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pl-10 bg-card/50 border-border/40 text-foreground placeholder:text-muted-foreground focus:border-primary"
                />
              </div>
            </div>

            <Button
              type="submit"
              disabled={isLoading}
              className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold h-11"
            >
              {isLoading ? 'Signing in...' : 'Sign In'}
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              Need access?{' '}
              <Link
                className="text-primary hover:underline"
                to={fromMain ? '/admin/register?from=main' : '/admin/register'}
              >
                Create admin account
              </Link>
            </p>
          </form>
        </GlassCard>

        <p className="text-center text-xs text-muted-foreground mt-8">
          Protected Admin Portal - Use VPN for access
        </p>
      </div>
    </div>
  )
}



