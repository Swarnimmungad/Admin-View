'use client'

import { ADMIN_PORTAL_URL } from '@/config/urls'
import { Button } from '@/components/ui/button'
import { Shield, Zap, Lock, AlertTriangle } from 'lucide-react'

export function HeroSection() {
  const openEmployeeAuth = () => {
    window.dispatchEvent(new Event('open-employee-auth'))
  }

  const openAdminPortal = () => {
    window.location.assign(ADMIN_PORTAL_URL)
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 sm:px-6 lg:px-8 pt-20 pb-12 bg-gradient-cyber">
      {/* Background orbs */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute w-96 h-96 bg-purple-500/10 rounded-full blur-3xl -top-20 -left-20 animate-pulse" />
        <div className="absolute w-96 h-96 bg-cyan-500/10 rounded-full blur-3xl -bottom-20 -right-20 animate-pulse" />
      </div>

      {/* Content */}
      <div className="relative z-10 max-w-4xl mx-auto text-center">
        {/* Badge */}
        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full glass mb-8">
          <Zap className="w-4 h-4 text-purple-400" />
          <span className="text-sm text-purple-300">Enterprise Security Platform</span>
        </div>

        {/* Main Heading */}
        <h1 className="text-5xl sm:text-6xl lg:text-7xl font-bold text-white mb-6 text-balance">
          Admin View
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-purple-400 via-purple-300 to-cyan-300"> Detection </span>
          Platform
        </h1>

        {/* Subheading */}
        <p className="text-lg sm:text-xl text-gray-300 mb-8 max-w-2xl mx-auto text-balance">
          Detect anomalous behavior before threats materialize. Privacy-first evidence collection with UEBA baselines, DLP signals,
          and ensemble risk scoring.
        </p>

        {/* CTA Buttons */}
        <div className="flex flex-col sm:flex-row gap-4 justify-center mb-12">
          <Button
            type="button"
            size="lg"
            onClick={openEmployeeAuth}
            className="bg-purple-600 hover:bg-purple-700 text-white glow-purple text-base"
          >
            Open Employee Panel
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            onClick={openAdminPortal}
            className="border-purple-500/30 text-purple-300 hover:text-purple-200 hover:border-purple-500/60 hover:glow-purple text-base bg-transparent"
          >
            Admin Portal
          </Button>
        </div>

        {/* Feature Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-16">
          {[
            { icon: Shield, label: 'UEBA Baseline', desc: 'Behavioral analysis' },
            { icon: AlertTriangle, label: 'Anomaly Detection', desc: 'Real-time scoring' },
            { icon: Lock, label: 'Privacy First', desc: 'Data protection' },
          ].map((item, idx) => (
            <div
              key={idx}
              className="glass p-6 rounded-2xl group hover:border-purple-500/50 transition-all duration-300 hover:glow-purple"
            >
              <item.icon className="w-8 h-8 text-purple-400 mb-3 mx-auto group-hover:scale-110 transition-transform" />
              <p className="font-semibold text-white mb-1">{item.label}</p>
              <p className="text-sm text-gray-400">{item.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

