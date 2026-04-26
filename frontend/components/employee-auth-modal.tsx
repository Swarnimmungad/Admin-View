'use client'

import React from 'react'
import { useNavigate } from 'react-router-dom'
import { X, Copy, Eye, EyeOff } from 'lucide-react'
import { employeeApi } from '@/lib/api'

type Props = {
  open: boolean
  onClose: () => void
}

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
const selectClass =
  'h-12 w-full rounded-lg border border-white/10 bg-[#1e1e32] px-3.5 text-[0.95rem] text-white outline-none transition-colors focus:border-[#1a9e6e]'
const buttonClass =
  'mt-2 h-12 w-full rounded-lg border-none bg-[linear-gradient(135deg,#1a9e6e,#0d7a54)] text-base font-bold tracking-[0.02em] text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60'

export function EmployeeAuthModal({ open, onClose }: Props) {
  const navigate = useNavigate()
  const [mode, setMode] = React.useState<'login' | 'register'>('login')
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')
  const [employeeId, setEmployeeId] = React.useState('')
  const [copied, setCopied] = React.useState(false)
  const [showLoginPassword, setShowLoginPassword] = React.useState(false)
  const [showRegisterPassword, setShowRegisterPassword] = React.useState(false)

  const [loginEmail, setLoginEmail] = React.useState('')
  const [loginPassword, setLoginPassword] = React.useState('')
  const [name, setName] = React.useState('')
  const [email, setEmail] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [department, setDepartment] = React.useState('Development')
  const [position, setPosition] = React.useState('')

  React.useEffect(() => {
    if (!open) return
    setError('')
  }, [open])

  if (!open) return null

  const doLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const result = await employeeApi.login(
        loginEmail.trim().toLowerCase(),
        loginPassword
      )
      localStorage.setItem('token', result.token)
      localStorage.setItem('employeeUser', JSON.stringify(result.user || {}))
      onClose()
      navigate('/employee/dashboard', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed')
    } finally {
      setLoading(false)
    }
  }

  const doRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    setEmployeeId('')
    try {
      const result = await employeeApi.register({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
        department,
        position,
      })
      setEmployeeId(result.employee.employeeId)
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
        // keep registration success UX even if auto-login fails
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center px-4">
      <div
        className="absolute inset-0 bg-black/85 backdrop-blur-[8px]"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-[460px] rounded-2xl border border-white/10 bg-[#12121f] p-8 shadow-[0_24px_64px_rgba(0,0,0,0.6)]">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 border-none bg-transparent p-0 text-[#666] transition-colors hover:text-white"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-6 flex items-center gap-3">
          <img src="/logo.svg" alt="Admin View" className="h-8 w-8" />
          <span className="text-[1.2rem] font-bold tracking-[0.04em] text-white">
            Employee Portal
          </span>
        </div>

        <div className="mb-6 flex rounded-lg bg-[#1a1a2e] p-1">
          <button
            type="button"
            className={`flex-1 rounded-md px-6 py-2 text-sm font-semibold transition-colors ${
              mode === 'login'
                ? 'bg-[#2a2a4a] text-white'
                : 'text-[#888]'
            }`}
            onClick={() => setMode('login')}
          >
            Login
          </button>
          <button
            type="button"
            className={`flex-1 rounded-md px-6 py-2 text-sm font-semibold transition-colors ${
              mode === 'register'
                ? 'bg-[#2a2a4a] text-white'
                : 'text-[#888]'
            }`}
            onClick={() => setMode('register')}
          >
            Register
          </button>
        </div>

        {mode === 'login' ? (
          <form onSubmit={doLogin} className="space-y-4">
            <div>
              <label className={labelClass}>Email</label>
              <div className={inputWrapperClass}>
                <span className="mr-2.5 text-[0.95rem] text-[#666]">✉</span>
                <input
                  className={inputClass}
                  placeholder="Enter your email"
                  type="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Password</label>
              <div className={inputWrapperClass}>
                <span className="mr-2.5 text-[0.95rem] text-[#666]">🔒</span>
                <input
                  className={inputClass}
                  placeholder="Enter your password"
                  type={showLoginPassword ? 'text' : 'password'}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="border-none bg-transparent p-0 text-[#666] transition-colors hover:text-white"
                  onClick={() => setShowLoginPassword((value) => !value)}
                  aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                >
                  {showLoginPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {error ? <p className="text-[0.85rem] text-[#ff6b6b]">{error}</p> : null}

            <button type="submit" disabled={loading} className={buttonClass}>
              {loading ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        ) : (
          <form onSubmit={doRegister} className="space-y-4">
            <div>
              <label className={labelClass}>Full Name</label>
              <div className={inputWrapperClass}>
                <input
                  className={inputClass}
                  placeholder="Full name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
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
                  {DEPARTMENTS.map((dep) => (
                    <option key={dep} value={dep}>
                      {dep}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Position</label>
                <div className={inputWrapperClass}>
                  <input
                    className={inputClass}
                    placeholder="Position"
                    value={position}
                    onChange={(e) => setPosition(e.target.value)}
                    required
                  />
                </div>
              </div>
            </div>

            <div>
              <label className={labelClass}>
                Email <span className="text-[#ff6b6b]">*</span>
              </label>
              <div className={inputWrapperClass}>
                <span className="mr-2.5 text-[0.95rem] text-[#666]">✉</span>
                <input
                  className={inputClass}
                  placeholder="Enter your email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Password</label>
              <div className={inputWrapperClass}>
                <span className="mr-2.5 text-[0.95rem] text-[#666]">🔒</span>
                <input
                  className={inputClass}
                  placeholder="Create a password"
                  type={showRegisterPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="border-none bg-transparent p-0 text-[#666] transition-colors hover:text-white"
                  onClick={() => setShowRegisterPassword((value) => !value)}
                  aria-label={
                    showRegisterPassword ? 'Hide password' : 'Show password'
                  }
                >
                  {showRegisterPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {employeeId ? (
              <div className="rounded-lg border border-[#1a9e6e]/40 bg-[#1a9e6e]/12 p-3">
                <p className="text-sm text-[#8ee0ba]">Employee ID</p>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <p className="text-lg font-semibold text-white">{employeeId}</p>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#1e1e32] px-3 py-1 text-xs text-white"
                    onClick={async () => {
                      await navigator.clipboard.writeText(employeeId)
                      setCopied(true)
                      setTimeout(() => setCopied(false), 1200)
                    }}
                  >
                    <Copy className="h-3 w-3" />
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            ) : null}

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
  )
}
