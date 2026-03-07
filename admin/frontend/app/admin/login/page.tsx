'use client'

import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, AlertCircle } from 'lucide-react'
import { adminApi } from '@/lib/api'
import { MAIN_WEBSITE_URL } from '@/lib/urls'

const overlayClass =
  'min-h-screen bg-[#05070b] flex items-center justify-center p-4'
const wrapperClass = 'fixed inset-0 bg-black/85 backdrop-blur-[8px]'
const modalClass =
  'relative w-full max-w-[460px] rounded-2xl border border-white/10 bg-[#12121f] p-8 shadow-[0_24px_64px_rgba(0,0,0,0.6)]'
const labelClass = 'mb-1.5 block text-[0.85rem] text-[#cccccc]'
const inputWrapperClass =
  'flex h-12 items-center rounded-lg border border-white/10 bg-[#1e1e32] px-3.5 transition-colors focus-within:border-[#1a9e6e]'
const inputClass =
  'h-full flex-1 border-none bg-transparent text-[0.95rem] text-white outline-none placeholder:text-[#444]'
const iconClass = 'mr-2.5 text-[0.95rem] text-[#666]'
const buttonClass =
  'mt-2 h-12 w-full rounded-lg border-none bg-[linear-gradient(135deg,#1a9e6e,#0d7a54)] text-base font-bold tracking-[0.02em] text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60'

export default function LoginPage() {
  const router = useNavigate()
  const [fromMain, setFromMain] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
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
    <div className={overlayClass}>
      <div className={wrapperClass} />
      <div className="relative z-10 w-full max-w-[460px]">
        <div className={modalClass}>
          <div className="mb-1 flex items-center gap-3">
            <img src="/logo.svg" alt="Admin View" className="h-8 w-8" />
            <span className="text-[1.2rem] font-bold tracking-[0.04em] text-white">
              Admin View
            </span>
          </div>

          <p className="mb-6 ml-11 text-[0.82rem] uppercase tracking-[0.06em] text-[#666]">
            Security Operations Console
          </p>

          <div className="mb-6 flex rounded-lg bg-[#1a1a2e] p-1">
            <button
              type="button"
              className="flex-1 rounded-md bg-[#2a2a4a] px-6 py-2 text-sm font-semibold text-white"
            >
              Login
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className={labelClass}>Email Address</label>
              <div className={inputWrapperClass}>
                <span className={iconClass}>✉</span>
                <input
                  type="email"
                  placeholder="admin@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Password</label>
              <div className={inputWrapperClass}>
                <span className={iconClass}>🔒</span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputClass}
                />
                <button
                  type="button"
                  className="border-none bg-transparent p-0 text-[#666] transition-colors hover:text-white"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {error ? (
              <div className="flex items-start gap-2 text-[0.85rem] text-[#ff6b6b]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>{error}</p>
              </div>
            ) : null}

            <button type="submit" disabled={isLoading} className={buttonClass}>
              {isLoading ? 'Signing in...' : 'Sign In'}
            </button>

            <p className="pt-1 text-center text-[0.75rem] leading-6 text-[#555]">
              Protected Admin Portal - Unauthorized access is logged and
              monitored.
            </p>
          </form>
        </div>

        <p className="mt-5 text-center text-xs text-[#666]">
          Need access?{' '}
          <Link
            className="text-[#1a9e6e] hover:underline"
            to={fromMain ? '/admin/register?from=main' : '/admin/register'}
          >
            Create admin account
          </Link>
        </p>
      </div>
    </div>
  )
}
