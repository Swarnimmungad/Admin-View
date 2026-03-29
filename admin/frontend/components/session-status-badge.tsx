'use client'

import React from 'react'

type SessionStatusBadgeProps = {
  isActive?: boolean | null
  lastSeen?: string | Date | null
  align?: 'start' | 'end'
}

function formatLastSeen(ts?: string | Date | null) {
  if (!ts) return 'Unknown'
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return 'Unknown'
  return date.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  })
}

export function SessionStatusBadge({ isActive = false, lastSeen = null, align = 'end' }: SessionStatusBadgeProps) {
  const [liveIsActive, setLiveIsActive] = React.useState(Boolean(isActive))

  React.useEffect(() => {
    setLiveIsActive(Boolean(isActive))
  }, [isActive])

  React.useEffect(() => {
    if (!lastSeen) {
      setLiveIsActive(false)
      return
    }

    const check = () => {
      const age = Date.now() - new Date(lastSeen).getTime()
      setLiveIsActive(Boolean(isActive) && age < 5 * 60 * 1000)
    }

    check()
    const interval = window.setInterval(check, 30000)
    return () => window.clearInterval(interval)
  }, [lastSeen, isActive])

  const alignClass = align === 'start' ? 'items-start text-left' : 'items-end text-right'

  return (
    <div className={`flex flex-col gap-1 ${alignClass}`}>
      <div className={`flex items-center gap-2 ${align === 'start' ? 'justify-start' : 'justify-end'}`}>
        <span
          className={`inline-block h-2.5 w-2.5 rounded-full ${
            liveIsActive ? 'bg-[#1a9e6e] active-session-pulse' : 'bg-[#6b7280]'
          }`}
        />
        <span className={`text-sm font-medium ${liveIsActive ? 'text-[#1a9e6e]' : 'text-[#6b7280]'}`}>
          {liveIsActive ? 'Active Session' : 'Offline'}
        </span>
      </div>
      {lastSeen ? (
        <span className="text-xs text-[#9ca3af]">Last seen: {formatLastSeen(lastSeen)}</span>
      ) : (
        <span className="text-xs text-[#9ca3af]">No session recorded</span>
      )}
    </div>
  )
}

export default React.memo(SessionStatusBadge)
