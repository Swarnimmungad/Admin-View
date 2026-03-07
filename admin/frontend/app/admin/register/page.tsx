'use client'

import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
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

const labelClass = 'mb-1.5 block text-[0.85rem] text-[#cccccc]'
const inputWrapperClass =
  'flex h-12 items-center rounded-lg border border-white/10 bg-[#1e1e32] px-3.5 transition-colors focus-within:border-[#1a9e6e]'
const inputClass =
  'h-full flex-1 border-none bg-transparent text-[0.95rem] text-white outline-none placeholder:text-[#444]'
const inputIconClass = 'mr-2.5 text-[0.95rem] text-[#666]'
const buttonClass =
  'mt-2 h-12 w-full rounded-lg border-none bg-[linear-gradient(135deg,#1a9e6e,#0d7a54)] text-base font-bold tracking-[0.02em] text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60'

export default function AdminRegisterPage() {
  const router = useNavigate()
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
        () =>
          router(fromMain ? '/admin/login?from=main' : '/admin/login', {
            replace: true,
          }),
        1000
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#05070b] p-4">
      <div className="fixed inset-0 bg-black/85 backdrop-blur-[8px]" />

      <div className="relative z-10 flex min-h-screen items-center justify-center py-6">
        <div className="w-full max-w-[460px] rounded-2xl border border-white/10 bg-[#12121f] p-8 shadow-[0_24px_64px_rgba(0,0,0,0.6)]">
          <div className="mb-6 flex items-center gap-3">
            <img src="/logo.svg" alt="Admin View" className="h-8 w-8" />
            <span className="text-[1.2rem] font-bold tracking-[0.04em] text-white">
              Admin View
            </span>
          </div>

          <div className="mb-6 flex rounded-lg bg-[#1a1a2e] p-1">
            <button
              type="button"
              className="flex-1 rounded-md px-6 py-2 text-sm font-semibold text-[#888] transition-colors hover:text-white"
              onClick={() =>
                router(fromMain ? '/admin/login?from=main' : '/admin/login')
              }
            >
              Login
            </button>
            <button
              type="button"
              className="flex-1 rounded-md bg-[#2a2a4a] px-6 py-2 text-sm font-semibold text-white"
            >
              Register
            </button>
          </div>

          <form onSubmit={onSubmit} className="space-y-4">
            {error ? (
              <div className="flex items-start gap-2 text-[0.85rem] text-[#ff6b6b]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>{error}</p>
              </div>
            ) : null}
            {success ? (
              <div className="rounded-lg border border-[#1a9e6e]/40 bg-[#1a9e6e]/12 p-3 text-[0.85rem] text-[#8ee0ba]">
                {success}
              </div>
            ) : null}

            <div>
              <label className={labelClass}>Username</label>
              <div className={inputWrapperClass}>
                <User className={inputIconClass} />
                <input
                  type="text"
                  placeholder="Username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Email Address</label>
              <div className={inputWrapperClass}>
                <Mail className={inputIconClass} />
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
                <Lock className={inputIconClass} />
                <input
                  type="password"
                  placeholder="Password (min 6 chars)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Departments Handled</label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {DEPARTMENTS.map((department) => {
                  const active = managedDepartments.includes(department)
                  return (
                    <button
                      key={department}
                      type="button"
                      onClick={() => toggleDepartment(department)}
                      className={`rounded-md border px-3 py-2 text-center text-[0.85rem] transition ${
                        active
                          ? 'border-[#1a9e6e] bg-[rgba(26,158,110,0.15)] font-semibold text-[#1a9e6e]'
                          : 'border-white/10 bg-[#1e1e32] text-[#888] hover:border-[#1a9e6e] hover:text-white'
                      }`}
                    >
                      {department}
                    </button>
                  )
                })}
              </div>
            </div>

            <button type="submit" disabled={loading} className={buttonClass}>
              {loading ? 'Creating account...' : 'Register'}
            </button>
          </form>

          <p className="mt-5 text-center text-[0.75rem] leading-6 text-[#555]">
            Already have an account?{' '}
            <Link
              to={fromMain ? '/admin/login?from=main' : '/admin/login'}
              className="cursor-pointer text-[#1a9e6e] underline hover:text-[#22c990]"
            >
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
