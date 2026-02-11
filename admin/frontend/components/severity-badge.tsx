import React from 'react'
import { cn } from '@/lib/utils'

type Severity = 'low' | 'medium' | 'high' | 'critical'
type Status = 'open' | 'investigating' | 'closed' | 'active'

interface SeverityBadgeProps {
  severity?: Severity
  status?: Status
  className?: string
}

const severityStyles = {
  low: 'bg-blue-500/20 text-blue-300 border border-blue-500/30',
  medium: 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/30',
  high: 'bg-orange-500/20 text-orange-300 border border-orange-500/30',
  critical: 'bg-red-500/20 text-red-300 border border-red-500/30',
}

const statusStyles = {
  open: 'bg-purple-500/20 text-purple-300 border border-purple-500/30',
  investigating:
    'bg-blue-500/20 text-blue-300 border border-blue-500/30',
  closed: 'bg-green-500/20 text-green-300 border border-green-500/30',
  active: 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30',
}

export function SeverityBadge({
  severity,
  status,
  className,
}: SeverityBadgeProps) {
  if (severity) {
    return (
      <span
        className={cn(
          'inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold',
          severityStyles[severity],
          className
        )}
      >
        {severity.charAt(0).toUpperCase() + severity.slice(1)}
      </span>
    )
  }

  if (status) {
    return (
      <span
        className={cn(
          'inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold',
          statusStyles[status],
          className
        )}
      >
        {status.charAt(0).toUpperCase() + status.slice(1)}
      </span>
    )
  }

  return null
}
