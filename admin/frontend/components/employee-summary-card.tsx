'use client'

import React from 'react'
import { Link } from 'react-router-dom'
import { GlassCard } from '@/components/glass-card'
import { SeverityBadge } from '@/components/severity-badge'

type EmployeeSummaryCardProps = {
  employee: {
    employeeId: string
    name: string
    department?: string
    position?: string
    riskLevel?: string
    itsScore?: { current?: number }
  }
}

function EmployeeSummaryCardBase({ employee }: EmployeeSummaryCardProps) {
  const score = employee?.itsScore?.current || 0
  return (
    <Link to={`/admin/app/employees/${encodeURIComponent(employee.employeeId)}`}>
      <GlassCard hover className="p-4 h-full cursor-pointer">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-semibold text-foreground">{employee.name || employee.employeeId}</p>
            <p className="text-xs text-muted-foreground mt-1">{employee.employeeId}</p>
            <p className="text-xs text-muted-foreground">
              {employee.department || 'Unknown'} {employee.position ? `â€¢ ${employee.position}` : ''}
            </p>
          </div>
          <SeverityBadge severity={(employee.riskLevel || 'low') as any} />
        </div>
        <div className="mt-4 flex items-center justify-between">
          <span className="text-xs text-muted-foreground">ITS Score</span>
          <span className="text-sm font-semibold text-primary">
            {Math.round(score * 100)}%
          </span>
        </div>
      </GlassCard>
    </Link>
  )
}

export const EmployeeSummaryCard = React.memo(EmployeeSummaryCardBase)


