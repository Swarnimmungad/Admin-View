import React from 'react'
import { GlassCard } from './glass-card'
import { cn } from '@/lib/utils'

export interface TimelineEvent {
  id: string
  timestamp: string
  title: string
  description?: string
  type: 'alert' | 'action' | 'evidence' | 'escalation'
}

interface TimelineProps {
  events: TimelineEvent[]
}

const typeColors = {
  alert: 'bg-red-500/20 border-red-500/50 text-red-300',
  action: 'bg-blue-500/20 border-blue-500/50 text-blue-300',
  evidence: 'bg-yellow-500/20 border-yellow-500/50 text-yellow-300',
  escalation: 'bg-orange-500/20 border-orange-500/50 text-orange-300',
}

export function Timeline({ events }: TimelineProps) {
  return (
    <div className="space-y-4">
      {events.map((event, index) => (
        <div key={event.id} className="flex gap-4">
          <div className="flex flex-col items-center">
            <div
              className={cn(
                'w-3 h-3 rounded-full border-2 border-primary',
                typeColors[event.type].split(' ')[0]
              )}
            />
            {index < events.length - 1 && (
              <div className="w-0.5 h-12 bg-border/50 mt-2" />
            )}
          </div>
          <GlassCard className={cn('flex-1 p-4', typeColors[event.type])}>
            <div className="flex items-start justify-between">
              <div className="flex-1">
                <p className="font-semibold text-sm">{event.title}</p>
                {event.description && (
                  <p className="text-xs mt-1 opacity-80">{event.description}</p>
                )}
              </div>
              <p className="text-xs opacity-70 ml-4 whitespace-nowrap">
                {event.timestamp}
              </p>
            </div>
          </GlassCard>
        </div>
      ))}
    </div>
  )
}
