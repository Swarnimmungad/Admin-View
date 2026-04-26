import React from 'react'

type StatusTag = 'normal' | 'active' | 'warning'

interface MetricCardProps {
  icon: React.ReactNode
  title: string
  value: string
  subtitle: string
  statusTag: StatusTag
}

const statusClass: Record<StatusTag, string> = {
  normal: 'bg-[color:var(--card-2)] text-[color:var(--muted)] border-[color:var(--border)]',
  active: 'bg-[color:var(--accent)]/20 text-[color:var(--accent)] border-[color:var(--accent)]/35',
  warning: 'bg-[color:var(--warning)]/20 text-[color:var(--warning)] border-[color:var(--warning)]/35',
}

export function MetricCard({ icon, title, value, subtitle, statusTag }: MetricCardProps) {
  return (
    <article className="glass border-[color:var(--border)] p-5">
      <div className="mb-4 flex items-center justify-between">
        <div className="rounded-xl bg-[color:var(--card-2)] p-3 text-[color:var(--accent)]">{icon}</div>
        <span className={`rounded-full border px-3 py-1 text-xs font-semibold capitalize ${statusClass[statusTag]}`}>
          {statusTag}
        </span>
      </div>
      <p className="text-2xl font-bold text-[color:var(--text)]">{value}</p>
      <p className="mt-2 text-lg font-semibold text-[color:var(--text)]">{title}</p>
      <p className="mt-1 text-sm text-[color:var(--muted)]">{subtitle}</p>
    </article>
  )
}
