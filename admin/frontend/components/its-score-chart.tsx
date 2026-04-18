'use client'

import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

type ScorePoint = {
  timestamp: string
  itsScore: number
  phoneBoost?: number
  headPoseBoost?: {
    total?: number
    layer1?: number
    layer2?: number
    layer3?: number
  } | number
}

function formatTimeLabel(timestamp: string) {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function normalizeHeadPoseBoost(value: ScorePoint['headPoseBoost']) {
  if (value && typeof value === 'object') {
    return {
      total: Number(value.total || 0),
      layer1: Number(value.layer1 || 0),
      layer2: Number(value.layer2 || 0),
      layer3: Number(value.layer3 || 0),
    }
  }
  const total = Number(value || 0)
  return { total, layer1: total, layer2: 0, layer3: 0 }
}

export function ITSScoreChart({
  data = [],
  threshold = 0.7,
}: {
  data?: ScorePoint[]
  threshold?: number
}) {
  const chartData = (Array.isArray(data) ? data : [])
    .filter((point) => point?.timestamp && typeof point?.itsScore === 'number')
    .sort(
      (a, b) =>
        new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    )
    .map((point) => {
      const headPoseBoost = normalizeHeadPoseBoost(point.headPoseBoost)
      return {
        time: formatTimeLabel(point.timestamp),
        its_score: Number(point.itsScore.toFixed(3)),
        phoneBoost: Number(point.phoneBoost || 0),
        headPoseBoost,
      }
    })

  const tooltipContent = ({ active, payload, label }: any) => {
    if (!active || !Array.isArray(payload) || !payload.length) return null
    const point = payload[0]?.payload || {}
    const boostParts = []
    if (Number(point.phoneBoost || 0) > 0) {
      boostParts.push(`Phone Boost: +${Number(point.phoneBoost).toFixed(2)}`)
    }
    if (Number(point.headPoseBoost?.total || 0) > 0) {
      boostParts.push(
        `Head Pose Boost: +${Number(point.headPoseBoost.total).toFixed(2)} (L1:${Number(point.headPoseBoost.layer1 || 0).toFixed(2)} L2:${Number(point.headPoseBoost.layer2 || 0).toFixed(2)} L3:${Number(point.headPoseBoost.layer3 || 0).toFixed(2)})`
      )
    }

    return (
      <div
        style={{
          background: '#1a1a26',
          border: '1px solid rgba(255,255,255,0.1)',
          borderRadius: '8px',
          color: '#ffffff',
          padding: '10px 12px',
        }}
      >
        <p style={{ color: '#ffffff', fontSize: '12px', fontWeight: 600 }}>{label}</p>
        <p style={{ color: '#dbe3ff', fontSize: '12px', marginTop: 6 }}>
          ITS Score: {Number(point.its_score || 0).toFixed(3)}
        </p>
        {boostParts.length ? (
          <p style={{ color: '#9ca3af', fontSize: '11px', marginTop: 6 }}>{boostParts.join(' | ')}</p>
        ) : null}
      </div>
    )
  }

  if (!chartData.length) {
    return (
      <div className="rounded-xl border border-white/8 bg-[#1a1a26] p-6">
        <div className="mb-6 flex items-center justify-between">
          <h3 className="text-lg font-semibold text-white">Risk Score Trend</h3>
        </div>
        <div className="flex h-[300px] flex-col items-center justify-center text-white/30">
          <div className="mb-3 text-4xl">📊</div>
          <p className="text-sm">No score history yet</p>
          <p className="mt-1 text-xs">
            Scores will appear as employees are monitored
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-white/8 bg-[#1a1a26] p-6">
      <div className="mb-6 flex items-center justify-between">
        <h3 className="text-lg font-semibold text-white">Risk Score Trend</h3>
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-1">
          <div className="rounded-xl bg-blue-500/15 px-4 py-2 text-xs text-blue-300">
            Trend
          </div>
        </div>
      </div>

      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={chartData} margin={{ top: 5, right: 20, bottom: 5, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
          <XAxis
            dataKey="time"
            stroke="#a0a0b8"
            tick={{ fill: '#a0a0b8', fontSize: 11 }}
          />
          <YAxis
            domain={[0, 1]}
            stroke="#a0a0b8"
            tick={{ fill: '#a0a0b8', fontSize: 11 }}
          />
          <Tooltip content={tooltipContent} />
          <ReferenceLine
            y={threshold}
            stroke="#ef4444"
            strokeDasharray="4 4"
            label={{ value: 'Breach', fill: '#ef4444', fontSize: 11 }}
          />
          <Line
            type="monotone"
            dataKey="its_score"
            stroke="#4f8ef7"
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, fill: '#4f8ef7' }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
