import React from 'react'
import { Keyboard, Clock3, Activity, MousePointer2, Type, AppWindow } from 'lucide-react'
import { MetricCard } from './MetricCard'
import type { VisibleParameterItem } from '@/lib/api'

interface DashboardMetrics {
  typingSpeed: string
  sessionTime: string
  activityLevel: string
  mouseSpeed: string
  keystrokes: string
  appsUsed: string
}

interface ActivityMetricsGridProps {
  metrics: DashboardMetrics
  visibleItems?: VisibleParameterItem[]
  metricsByKey?: Record<string, string>
}

const FALLBACK_ITEMS: VisibleParameterItem[] = [
  { key: 'typingSpeed', label: 'Typing Speed', group: 'behavior', unit: 'WPM', enabled: true },
  { key: 'sessionDuration', label: 'Session Time', group: 'session', unit: '', enabled: true },
  { key: 'activityLevel', label: 'Activity Level', group: 'behavior', unit: '', enabled: true },
  { key: 'mouseSpeed', label: 'Mouse Speed', group: 'behavior', unit: 'px/s', enabled: true },
  { key: 'keystrokes', label: 'Keystrokes', group: 'behavior', unit: 'count', enabled: true },
  { key: 'appsUsed', label: 'Apps Used', group: 'system', unit: 'count', enabled: true },
]

const iconByKey: Record<string, React.ReactNode> = {
  typingSpeed: <Keyboard className="h-5 w-5" />,
  sessionDuration: <Clock3 className="h-5 w-5" />,
  activityLevel: <Activity className="h-5 w-5" />,
  mouseSpeed: <MousePointer2 className="h-5 w-5" />,
  keystrokes: <Type className="h-5 w-5" />,
  appsUsed: <AppWindow className="h-5 w-5" />,
}

const subtitleByKey: Record<string, string> = {
  typingSpeed: 'Words per minute',
  sessionDuration: 'Current active session',
  activityLevel: 'Current behavioral intensity',
  mouseSpeed: 'Cursor velocity',
  keystrokes: 'Current session input volume',
  appsUsed: 'Distinct active applications',
}

export function ActivityMetricsGrid({ metrics, visibleItems, metricsByKey }: ActivityMetricsGridProps) {
  const enabledItems = (visibleItems?.filter((i) => i.enabled !== false) || FALLBACK_ITEMS).slice(0, 12)
  const legacyMap: Record<string, string> = {
    typingSpeed: metrics.typingSpeed,
    sessionDuration: metrics.sessionTime,
    activityLevel: metrics.activityLevel,
    mouseSpeed: metrics.mouseSpeed,
    keystrokes: metrics.keystrokes,
    appsUsed: metrics.appsUsed,
  }

  return (
    <section>
      <h3 className="mb-4 flex items-center gap-2 text-2xl font-semibold text-[color:var(--text)]">
        <Activity className="h-6 w-6 text-[color:var(--success)]" />
        Your Activity Metrics
      </h3>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {enabledItems.map((item) => (
          <MetricCard
            key={item.key}
            icon={iconByKey[item.key] || <Activity className="h-5 w-5" />}
            title={item.label}
            value={metricsByKey?.[item.key] || legacyMap[item.key] || 'Not available'}
            subtitle={subtitleByKey[item.key] || `Group: ${item.group || 'behavior'}`}
            statusTag={item.key === 'activityLevel' ? 'active' : 'normal'}
          />
        ))}
      </div>
    </section>
  )
}
