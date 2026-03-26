'use client'

import React from 'react'
import { Link } from 'react-router-dom'
import { EmployeeActionPanel } from '@/components/EmployeeActionPanel'
import { GlassCard } from '@/components/glass-card'
import { SessionStatusBadge } from '@/components/session-status-badge'

type EmployeeSummaryCardProps = {
  employee: {
    _id?: string
    employeeId: string
    name: string
    department?: string
    position?: string
    riskLevel?: string
    itsScore?: { current?: number }
    isActive?: boolean
    lastSeen?: string | null
    lastActivity?: string | null
  }
}

function ITSBadge({ score }: { score: number }) {
  const classes =
    score >= 0.7
      ? 'border-red-500/30 bg-red-500/20 text-red-400'
      : score >= 0.3
        ? 'border-amber-500/30 bg-amber-500/20 text-amber-400'
        : 'border-green-500/30 bg-green-500/20 text-green-400'

  const label = score >= 0.7 ? 'BREACH' : score >= 0.3 ? 'ELEVATED' : 'SAFE'

  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${classes}`}>
      {label} {score.toFixed(3)}
    </span>
  )
}

function EmployeeSummaryCardBase({ employee }: EmployeeSummaryCardProps) {
  const score = Number(employee?.itsScore?.current || 0)
  const [isLocked, setIsLocked] = React.useState(false)

  return (
    <Link to={`/admin/app/employees/${encodeURIComponent(employee.employeeId)}`}>
      <GlassCard
        hover
        className="h-full cursor-pointer rounded-xl border border-white/8 bg-[#1a1a26] p-5 transition-colors hover:border-white/15"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-base font-semibold text-white">
              {isLocked ? '🔒 ' : score >= 0.7 ? '🚨 ' : ''}
              {employee.name || employee.employeeId}
            </p>
            <p className="mt-1 text-xs text-white/65">{employee.employeeId}</p>
            <p className="mt-1 text-xs text-white/50">
              {employee.department || 'Unknown'}
              {employee.position ? ` • ${employee.position}` : ''}
            </p>
          </div>
          {isLocked ? (
            <span className="inline-flex rounded-full border border-red-500/30 bg-red-500/20 px-2 py-0.5 text-xs font-medium text-red-300">
              LOCKED
            </span>
          ) : (
            <ITSBadge score={score} />
          )}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-white/6 pt-4">
          <div>
            <p className="text-[11px] uppercase tracking-[0.08em] text-white/40">Department</p>
            <p className="mt-1 text-sm text-white">{employee.department || 'Unknown'}</p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-[0.08em] text-white/40">ITS Score</p>
            <p className="mt-1 text-sm font-semibold text-white">{score.toFixed(3)}</p>
          </div>
        </div>

        <div className="mt-4 border-t border-white/6 pt-4">
          <SessionStatusBadge
            isActive={employee.isActive}
            lastSeen={employee.lastSeen || employee.lastActivity || null}
            align="start"
          />
        </div>

        <EmployeeActionPanel
          employee={employee}
          className="mt-4 border-t border-white/6 pt-4"
          onLockStateChange={setIsLocked}
        />
      </GlassCard>
    </Link>
  )
}

export const EmployeeSummaryCard = React.memo(EmployeeSummaryCardBase)
