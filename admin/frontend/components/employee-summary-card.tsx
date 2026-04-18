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
    latestItsSignal?: any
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


function SignalBadge({ label, tone }: { label: string; tone: 'red' | 'orange' | 'yellow' | 'green' | 'slate' }) {
  const tones = {
    red: 'border-red-500/30 bg-red-500/20 text-red-300',
    orange: 'border-orange-500/30 bg-orange-500/20 text-orange-300',
    yellow: 'border-amber-500/30 bg-amber-500/20 text-amber-300',
    green: 'border-emerald-500/30 bg-emerald-500/20 text-emerald-300',
    slate: 'border-white/10 bg-white/5 text-white/60',
  }
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium ${tones[tone]}`}>{label}</span>
}

function EmployeeSummaryCardBase({ employee }: EmployeeSummaryCardProps) {
  const score = Number(employee?.itsScore?.current || 0)
  const [isLocked, setIsLocked] = React.useState(false)
  const zeroDay = employee?.latestItsSignal?.zeroDayResult
  const dna = employee?.latestItsSignal?.dnaResult
  const browser = employee?.latestItsSignal?.browserExfilData
  const posture = employee?.latestItsSignal?.headPoseData
  const postureBoost = employee?.latestItsSignal?.headPoseBoost || {}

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

        <div className="mt-3 flex flex-wrap gap-2">
          {zeroDay?.isAnomaly && Number(zeroDay?.anomalyScore || 0) >= 0.7 ? <SignalBadge label="Novel Threat" tone="red" /> : Number(zeroDay?.anomalyScore || 0) >= 0.55 ? <SignalBadge label="Borderline" tone="yellow" /> : null}
          {dna?.profileReady ? (dna?.isMatch ? (Number(dna?.similarityScore || 0) < 0.8 ? <SignalBadge label="Weak DNA Match" tone="yellow" /> : <SignalBadge label="DNA Match" tone="green" />) : <SignalBadge label="DNA Mismatch" tone="red" />) : <SignalBadge label="Building DNA" tone="slate" />}
          {String(posture?.postureLabel || 'NEUTRAL') === 'HEAD_DOWN'
            ? Number(postureBoost?.layer2 || 0) >= 0.22
              ? <SignalBadge label="Head Down + Fast Typing" tone="red" />
              : Number(postureBoost?.layer2 || 0) >= 0.13
                ? <SignalBadge label="Head Down + Typing" tone="orange" />
                : Number(postureBoost?.layer2 || 0) > 0
                  ? <SignalBadge label="Head Down + Moderate Typing" tone="yellow" />
                  : <SignalBadge label="Head Down" tone="slate" />
            : null}
          {String(browser?.exfilRisk || "CLEAR") === "HIGH" ? <SignalBadge label="Uploading" tone="red" /> : String(browser?.exfilRisk || "CLEAR") === "MEDIUM" ? <SignalBadge label="Cloud Access" tone="yellow" /> : String(browser?.exfilRisk || "CLEAR") === "LOW" ? <SignalBadge label="Suspicious Site" tone="yellow" /> : null}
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
