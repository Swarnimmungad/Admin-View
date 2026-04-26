'use client'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Database,
  Eye,
  Zap,
  LineChart,
  Users,
  FileText,
  CheckCircle2,
  Lock,
  AlertCircle,
  Gauge,
  Shield,
  Layers,
} from 'lucide-react'

export function FeaturesSection() {
  const features = [
    {
      icon: Database,
      title: 'UEBA Baseline',
      description: 'Establishes user and entity behavioral baselines for accurate anomaly detection and threat identification.',
      category: 'Detection',
    },
    {
      icon: AlertCircle,
      title: 'DLP Signals',
      description: 'Data loss prevention signals integrated into risk assessment for comprehensive threat coverage.',
      category: 'Prevention',
    },
    {
      icon: Gauge,
      title: 'Anomaly Score',
      description: 'Real-time behavioral anomaly scoring with configurable sensitivity thresholds.',
      category: 'Scoring',
    },
    {
      icon: LineChart,
      title: 'Ensemble Risk Score',
      description: 'Combines multiple detection signals into a unified risk assessment for improved accuracy.',
      category: 'Analysis',
    },
    {
      icon: Eye,
      title: 'Privacy-First Evidence',
      description: 'Event-triggered collection only. Raw data deleted after processing. Redacted screenshots for privacy.',
      category: 'Privacy',
    },
    {
      icon: FileText,
      title: 'Audit Logs',
      description: 'Complete audit trail of all activities and system events for compliance and investigation.',
      category: 'Compliance',
    },
    {
      icon: Lock,
      title: 'RBAC',
      description: 'Role-based access control with granular permission management and security policies.',
      category: 'Security',
    },
    {
      icon: Zap,
      title: 'Data Retention',
      description: 'Configurable retention policies with automatic cleanup and secure data handling.',
      category: 'Management',
    },
  ]

  return (
    <section className="min-h-screen py-24 px-4 sm:px-6 lg:px-8 bg-gradient-cyber">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="text-center mb-16">
          <h2 className="text-4xl sm:text-5xl font-bold text-white mb-4 text-balance">
            Comprehensive Threat
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-cyan-300"> Detection Suite</span>
          </h2>
          <p className="text-lg text-gray-300 max-w-2xl mx-auto text-balance">
            Enterprise-grade detection, analysis, and response capabilities built for modern security operations.
          </p>
        </div>

        {/* Features Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {features.map((feature, idx) => (
            <Card
              key={idx}
              className="glass border-purple-500/20 hover:border-purple-500/50 transition-all duration-300 group hover:glow-purple"
            >
              <CardHeader>
                <feature.icon className="w-8 h-8 text-purple-400 mb-3 group-hover:scale-110 transition-transform" />
                <CardTitle className="text-white">{feature.title}</CardTitle>
                <CardDescription className="text-purple-300/70">{feature.category}</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-gray-300 text-sm">{feature.description}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Key Benefits */}
        <div className="mt-24 grid grid-cols-1 md:grid-cols-2 gap-12">
          <div className="glass rounded-2xl p-8 border-purple-500/20">
            <div className="flex items-center gap-3 mb-4">
              <Shield className="w-6 h-6 text-purple-400" />
              <h3 className="text-xl font-bold text-white">Enterprise Security</h3>
            </div>
            <ul className="space-y-3">
              {[
                'Multi-layer threat detection',
                'Encryption at rest and in transit',
                'Regular security audits',
                'Incident response workflows',
              ].map((item, idx) => (
                <li key={idx} className="flex items-center gap-2 text-gray-300">
                  <CheckCircle2 className="w-5 h-5 text-purple-400 flex-shrink-0" />
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="glass rounded-2xl p-8 border-purple-500/20">
            <div className="flex items-center gap-3 mb-4">
              <Layers className="w-6 h-6 text-purple-400" />
              <h3 className="text-xl font-bold text-white">Advanced Analytics</h3>
            </div>
            <ul className="space-y-3">
              {[
                'Machine learning powered insights',
                'Behavioral pattern recognition',
                'Predictive risk scoring',
                'Custom alert configurations',
              ].map((item, idx) => (
                <li key={idx} className="flex items-center gap-2 text-gray-300">
                  <CheckCircle2 className="w-5 h-5 text-purple-400 flex-shrink-0" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  )
}
