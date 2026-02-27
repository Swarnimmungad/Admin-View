import React from 'react'

type SecurityLogoProps = {
  className?: string
}

export function SecurityLogo({ className = 'h-8 w-8' }: SecurityLogoProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label="Admin View Security Logo"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="adminShieldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#32b4ff" />
          <stop offset="100%" stopColor="#1d6dff" />
        </linearGradient>
      </defs>
      <path
        d="M32 4l20 8v17c0 13.6-8.6 24.9-20 31-11.4-6.1-20-17.4-20-31V12l20-8z"
        fill="none"
        stroke="url(#adminShieldGrad)"
        strokeWidth="4"
      />
      <path
        d="M21 33l7 7 15-15"
        fill="none"
        stroke="#30e0a1"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
