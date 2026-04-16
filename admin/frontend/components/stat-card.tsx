import React from 'react'
import { GlassCard } from './glass-card'
import { cn } from '@/lib/utils'

interface StatCardProps {
  label: string
  value: string | number
  subtext?: string
  icon?: React.ReactNode
  trend?: 'up' | 'down' | 'neutral'
  accent?: 'blue' | 'red' | 'amber' | 'green'
  className?: string
}

const accentStyles = {
  blue: 'border-l-[3px] border-l-[#4f8ef7] shadow-[0_0_20px_rgba(79,142,247,0.08)]',
  red: 'border-l-[3px] border-l-[#ef4444] shadow-[0_0_20px_rgba(239,68,68,0.08)]',
  amber: 'border-l-[3px] border-l-[#f59e0b] shadow-[0_0_20px_rgba(245,158,11,0.08)]',
  green: 'border-l-[3px] border-l-[#22c55e] shadow-[0_0_20px_rgba(34,197,94,0.08)]',
}

export function StatCard({
  label,
  value,
  subtext,
  icon,
  accent = 'blue',
  className,
}: StatCardProps) {
  return (
    <GlassCard hover className={cn('metric-card', accentStyles[accent], className)}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1">
          <p className="label">{label}</p>
          <p className="value mt-1">{value}</p>
          {subtext && <p className="mt-1 text-xs text-muted-foreground">{subtext}</p>}
        </div>
        {icon && <div className="mt-1 text-white/70">{icon}</div>}
      </div>
    </GlassCard>
  )
}
