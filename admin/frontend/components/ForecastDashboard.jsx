import React from 'react'
import { createChart, LineStyle } from 'lightweight-charts'
import { adminApi } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { useNavigate } from 'react-router-dom'

function formatRelativeBreach(ts) {
  if (!ts) return 'No breach forecast'
  const target = new Date(ts).getTime()
  const diffHrs = Math.round((target - Date.now()) / (1000 * 60 * 60))
  if (diffHrs <= 0) return 'Imminent'
  if (diffHrs < 24) return `In ~${diffHrs} hours`
  return new Date(ts).toLocaleString()
}

function trendTone(trend) {
  if (trend === 'RISING') return 'text-red-300 border-red-500/30 bg-red-500/15'
  if (trend === 'FALLING') return 'text-emerald-300 border-emerald-500/30 bg-emerald-500/15'
  return 'text-white/70 border-white/10 bg-white/5'
}

export default function ForecastDashboard() {
  const navigate = useNavigate()
  const chartRef = React.useRef(null)
  const containerRef = React.useRef(null)
  const [forecasts, setForecasts] = React.useState([])
  const [selectedEmployeeId, setSelectedEmployeeId] = React.useState('')
  const [loading, setLoading] = React.useState(true)
  const [lastUpdated, setLastUpdated] = React.useState('')

  React.useEffect(() => {
    let mounted = true
    const load = async () => {
      try {
        const response = await adminApi.forecastDashboard()
        if (!mounted) return
        const items = Array.isArray(response?.forecasts) ? response.forecasts : []
        setForecasts(items)
        setSelectedEmployeeId((current) => current || items[0]?.employeeId || '')
        setLastUpdated(response?.generatedAt || new Date().toISOString())
      } finally {
        if (mounted) setLoading(false)
      }
    }
    void load()
    const id = setInterval(() => void load(), 10 * 60 * 1000)
    return () => {
      mounted = false
      clearInterval(id)
    }
  }, [])

  const selected = React.useMemo(() => forecasts.find((item) => item.employeeId === selectedEmployeeId) || forecasts[0] || null, [forecasts, selectedEmployeeId])
  const breachEmployees = React.useMemo(() => forecasts.filter((item) => item.willBreachThreshold).sort((a, b) => new Date(a.estimatedBreachAt || 0).getTime() - new Date(b.estimatedBreachAt || 0).getTime()), [forecasts])

  React.useEffect(() => {
    if (!containerRef.current || !selected) return
    containerRef.current.innerHTML = ''
    const chart = createChart(containerRef.current, {
      width: containerRef.current.clientWidth || 900,
      height: 360,
      layout: { background: { color: '#12121f' }, textColor: '#c7cad1' },
      grid: { vertLines: { color: 'rgba(255,255,255,0.06)' }, horzLines: { color: 'rgba(255,255,255,0.06)' } },
      rightPriceScale: { borderColor: 'rgba(255,255,255,0.1)' },
      timeScale: { borderColor: 'rgba(255,255,255,0.1)' },
    })
    chartRef.current = chart

    const historicalSeries = chart.addAreaSeries({ lineColor: '#3b82f6', topColor: 'rgba(59,130,246,0.35)', bottomColor: 'rgba(59,130,246,0.04)' })
    historicalSeries.setData((selected.historicalScores || []).map((point) => ({ time: Math.floor(new Date(point.timestamp).getTime() / 1000), value: Number(point.itsScore || 0) })))

    const forecastSeries = chart.addLineSeries({ color: '#f97316', lineWidth: 3, lineStyle: LineStyle.Dashed })
    forecastSeries.setData((selected.forecast || []).map((point) => ({ time: Math.floor(new Date(point.timestamp).getTime() / 1000), value: Number(point.predictedScore || 0) })))

    const upperSeries = chart.addLineSeries({ color: 'rgba(249,115,22,0.35)', lineWidth: 1 })
    upperSeries.setData((selected.forecast || []).map((point) => ({ time: Math.floor(new Date(point.timestamp).getTime() / 1000), value: Number(point.confidenceHigh || 0) })))
    const lowerSeries = chart.addLineSeries({ color: 'rgba(249,115,22,0.35)', lineWidth: 1 })
    lowerSeries.setData((selected.forecast || []).map((point) => ({ time: Math.floor(new Date(point.timestamp).getTime() / 1000), value: Number(point.confidenceLow || 0) })))

    const thresholdSeries = chart.addLineSeries({ color: 'rgba(239,68,68,0.65)', lineWidth: 2, lineStyle: LineStyle.Dashed })
    const timeline = [...(selected.historicalScores || []), ...(selected.forecast || [])]
    thresholdSeries.setData(timeline.map((point) => ({ time: Math.floor(new Date(point.timestamp).getTime() / 1000), value: 0.7 })))

    const nowTs = Math.floor(Date.now() / 1000)
    chart.timeScale().setVisibleRange({ from: Math.min(...timeline.map((p) => Math.floor(new Date(p.timestamp).getTime() / 1000)), nowTs - 86400), to: Math.max(...timeline.map((p) => Math.floor(new Date(p.timestamp).getTime() / 1000)), nowTs + 86400) })

    const handleResize = () => chart.applyOptions({ width: containerRef.current?.clientWidth || 900 })
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
      chart.remove()
    }
  }, [selected])

  return (
    <section className="rounded-xl border border-white/10 bg-[#12121f] p-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Risk Forecast</h2>
          <p className="mt-1 text-sm text-[#9ca3af]">Past 7 days of actual ITS scores plus 48-hour forecast with estimated confidence intervals.</p>
        </div>
        <p className="text-xs text-[#71717f]">Last updated: {lastUpdated ? new Date(lastUpdated).toLocaleString() : 'Loading...'}</p>
      </div>

      <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {breachEmployees.length ? breachEmployees.map((item) => (
          <div key={item.employeeId} className="rounded-xl border border-red-500/20 bg-gradient-to-br from-red-500/10 to-transparent p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">{item.employeeName || item.employeeId}</p>
                <p className="mt-1 text-xs text-[#9ca3af]">Current {Number(item.currentScore || 0).toFixed(2)} ? Peak {Number(item.peakPredictedScore || 0).toFixed(2)}</p>
              </div>
              <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${trendTone(item.trendDirection)}`}>{item.trendDirection}</span>
            </div>
            <p className="mt-3 text-sm text-red-200">Estimated breach: {formatRelativeBreach(item.estimatedBreachAt)}</p>
            <Button className="mt-4 bg-[#1e1e32] hover:bg-[#2a2a40]" onClick={() => navigate(`/admin/app/employees/${encodeURIComponent(item.employeeId)}`)}>Watch Employee</Button>
          </div>
        )) : <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm text-[#9ca3af] md:col-span-2 xl:col-span-3">No employees are currently forecast to breach in the next 48 hours.</div>}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select value={selectedEmployeeId} onChange={(event) => setSelectedEmployeeId(event.target.value)} className="rounded-lg border border-white/10 bg-[#1a1a26] px-3 py-2 text-sm text-white outline-none">
          {forecasts.map((item) => <option key={item.employeeId} value={item.employeeId}>{item.employeeName || item.employeeId}</option>)}
        </select>
        <span className="text-xs text-[#71717f]">Historical = blue, predicted = dashed orange, confidence = soft orange, threshold = red dashed.</span>
      </div>
      <div ref={containerRef} className="h-[360px] w-full overflow-hidden rounded-xl border border-white/10 bg-[#0f1018]" />

      <div className="mt-6 overflow-hidden rounded-xl border border-white/10 bg-[#151623]">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-[#1b1c2a] text-left text-[11px] uppercase tracking-[0.08em] text-white/45">
              <tr>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Current Score</th>
                <th className="px-4 py-3">Peak Forecast</th>
                <th className="px-4 py-3">Trend</th>
                <th className="px-4 py-3">Est. Breach</th>
                <th className="px-4 py-3">Watch</th>
              </tr>
            </thead>
            <tbody>
              {forecasts.map((item, index) => {
                const peak = Number(item.peakPredictedScore || 0)
                const peakTone = peak >= 0.7 ? 'bg-red-500/20 text-red-300' : peak >= 0.5 ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/20 text-emerald-300'
                return (
                  <tr key={item.employeeId} className={index % 2 === 0 ? 'bg-[#171826]' : 'bg-[#12131f]'}>
                    <td className="px-4 py-3 text-white">{item.employeeName || item.employeeId}</td>
                    <td className="px-4 py-3 text-white">{Number(item.currentScore || 0).toFixed(2)}</td>
                    <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${peakTone}`}>{peak.toFixed(2)}</span></td>
                    <td className="px-4 py-3 text-white">{item.trendDirection}</td>
                    <td className="px-4 py-3 text-[#9ca3af]">{item.estimatedBreachAt ? formatRelativeBreach(item.estimatedBreachAt) : 'None'}</td>
                    <td className="px-4 py-3"><Button variant="outline" className="border-white/10 bg-transparent" onClick={() => navigate(`/admin/app/employees/${encodeURIComponent(item.employeeId)}`)}>Watch</Button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
