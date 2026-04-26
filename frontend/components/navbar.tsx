'use client'

import React from 'react'
import { Link } from 'react-router-dom'
import { ADMIN_PORTAL_URL } from '@/config/urls'
import { Button } from '@/components/ui/button'
import { SecurityLogo } from '@/components/security-logo'

export function Navbar() {
  const openEmployeePanel = React.useCallback(() => {
    window.dispatchEvent(new Event('open-employee-auth'))
  }, [])

  const openAdminPortal = React.useCallback(() => {
    window.location.assign(ADMIN_PORTAL_URL)
  }, [])

  return (
    <nav className="fixed top-0 z-50 w-full backdrop-blur-xl bg-black/30 border-b border-purple-500/20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <Link to="/" className="flex items-center gap-2 group">
            <SecurityLogo className="w-8 h-8 transition-transform group-hover:scale-105" />
            <span className="text-xl font-bold text-white group-hover:text-purple-300 transition-colors">Admin View</span>
          </Link>

          {/* Navigation Links */}
          <div className="hidden md:flex items-center gap-8">
            <Link to="/" className="text-gray-300 hover:text-purple-300 transition-colors text-sm font-medium">
              Home
            </Link>
            <Link to="/features" className="text-gray-300 hover:text-purple-300 transition-colors text-sm font-medium">
              Features
            </Link>
          </div>

          {/* CTA Buttons */}
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={openEmployeePanel}
              className="border-purple-500/30 text-purple-300 hover:text-purple-200 hover:border-purple-500/60 hover:glow-purple bg-transparent"
            >
              Employee Panel
            </Button>
            <Button
              type="button"
              onClick={openAdminPortal}
              className="bg-purple-600 hover:bg-purple-700 text-white glow-purple"
            >
              Admin View Console
            </Button>
          </div>
        </div>
      </div>
    </nav>
  )
}

