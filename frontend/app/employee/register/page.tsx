'use client'

import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Copy, Eye, EyeOff } from 'lucide-react'
import { employeeApi } from '@/lib/api'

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
const buttonClass =
  'mt-2 h-12 w-full rounded-lg border-none bg-[linear-gradient(135deg,#1a9e6e,#0d7a54)] text-base font-bold tracking-[0.02em] text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60'
const selectClass =
  'h-12 w-full rounded-lg border border-white/10 bg-[#1e1e32] px-3.5 text-[0.95rem] text-white outline-none transition-colors focus:border-[#1a9e6e]'

export default function EmployeeRegisterPage() {
  const router = useNavigate()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [department, setDepartment] = useState('Development')
  const [position, setPosition] = useState('')
  const [createdEmployeeId, setCreatedEmployeeId] = useState('')
  const [copied, setCopied] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    setCreatedEmployeeId('')
    try {
      const result = await employeeApi.register({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
        department,
        position: position.trim(),
      })
      if (!result.success || !result.employee?.employeeId) {
        throw new Error('Registration failed')
      }
      setCreatedEmployeeId(result.employee.employeeId)
      try {
        const loginResult = await employeeApi.login(
          email.trim().toLowerCase(),
          password
        )
        if (loginResult?.token) {
          localStorage.setItem('token', loginResult.token)
          localStorage.setItem('employeeUser', JSON.stringify(loginResult.user || {}))
        }
      } catch {
        // allow normal post-registration login flow if auto-login fails
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed')
    } finally {
      setLoading(false)
    }
  }

  const handleCopyEmployeeId = async () => {
    if (!createdEmployeeId) return
    try {
      await navigator.clipboard.writeText(createdEmployeeId)
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="relative min-h-screen bg-[#05070b] px-4 py-12">
      <div className="fixed inset-0 bg-black/85 backdrop-blur-[8px]" />

      <Link
        to="/employee/login"
        className="absolute left-6 top-6 z-20 flex items-center gap-2 text-sm text-[#888] transition-colors hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to login
      </Link>

      <div className="relative z-10 flex min-h-[calc(100vh-6rem)] items-center justify-center">
        <div className="w-full max-w-[460px] rounded-2xl border border-white/10 bg-[#12121f] p-8 shadow-[0_24px_64px_rgba(0,0,0,0.6)]">
          <div className="mb-6 flex items-center gap-3">
            <img src="/logo.svg" alt="Admin View" className="h-8 w-8" />
            <span className="text-[1.2rem] font-bold tracking-[0.04em] text-white">
              Employee Portal
            </span>
          </div>

          <div className="mb-6 flex rounded-lg bg-[#1a1a2e] p-1">
            <Link
              to="/employee/login"
              className="flex-1 rounded-md px-6 py-2 text-center text-sm font-semibold text-[#888] transition-colors hover:text-white"
            >
              Login
            </Link>
            <button
              type="button"
              className="flex-1 rounded-md bg-[#2a2a4a] px-6 py-2 text-sm font-semibold text-white"
            >
              Register
            </button>
          </div>

          {createdEmployeeId ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-[#1a9e6e]/40 bg-[#1a9e6e]/12 p-4">
                <div className="flex items-center gap-2 font-semibold text-[#8ee0ba]">
                  <CheckCircle2 className="h-5 w-5" />
                  Registration successful
                </div>
                <p className="mt-2 text-sm text-white">Your Employee ID</p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <p className="text-2xl font-bold tracking-wide text-white">
                    {createdEmployeeId}
                  </p>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#1e1e32] px-3 py-1 text-xs text-white"
                    onClick={handleCopyEmployeeId}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
              <button
                className={buttonClass}
                onClick={() => router('/employee/login', { replace: true })}
              >
                Continue to Login
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="name" className={labelClass}>
                  Full Name
                </label>
                <div className={inputWrapperClass}>
                  <input
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className={inputClass}
                    placeholder="Full name"
                    required
                  />
                </div>
              </div>

              <div>
                <label htmlFor="email" className={labelClass}>
                  Email Address
                </label>
                <div className={inputWrapperClass}>
                  <span className="mr-2.5 text-[0.95rem] text-[#666]">✉</span>
                  <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={inputClass}
                    placeholder="Enter your email"
                    required
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className={labelClass}>
                  Password
                </label>
                <div className={inputWrapperClass}>
                  <span className="mr-2.5 text-[0.95rem] text-[#666]">🔒</span>
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={inputClass}
                    placeholder="Create a password"
                    required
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

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>Department</label>
                  <select
                    className={selectClass}
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                  >
                    {DEPARTMENTS.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="position" className={labelClass}>
                    Position
                  </label>
                  <div className={inputWrapperClass}>
                    <input
                      id="position"
                      value={position}
                      onChange={(e) => setPosition(e.target.value)}
                      className={inputClass}
                      placeholder="Position"
                      required
                    />
                  </div>
                </div>
              </div>

              {error ? <p className="text-[0.85rem] text-[#ff6b6b]">{error}</p> : null}

              <button type="submit" disabled={loading} className={buttonClass}>
                {loading ? 'Creating account...' : 'Create Account'}
              </button>
            </form>
          )}

          <p className="mt-5 text-center text-[0.75rem] leading-6 text-[#555]">
            By signing in, you agree to behavioral monitoring and data collection
            for security purposes. All activity is logged and monitored.
          </p>
        </div>
      </div>
    </div>
  )
}
