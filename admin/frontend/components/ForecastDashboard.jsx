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

function trendCopy(trend) {
  if (trend === 'RISING') return 'Rising'
  if (trend === 'FALLING') return 'Falling'
  return 'Stable'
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
    <section className="overflow-hidden rounded-[2rem] border border-white/10 bg-[radial-gradient(circle_at_top_left,rgba(59,130,246,0.12),transparent_28%),radial-gradient(circle_at_top_right,rgba(249,115,22,0.12),transparent_24%),#12121f] p-6 shadow-[0_24px_80px_rgba(4,8,20,0.45)]">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 rounded-[1.6rem] border border-white/10 bg-white/[0.03] px-5 py-5 backdrop-blur-sm">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-400/20 bg-sky-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.24em] text-sky-200">
            Forecast Intelligence
          </div>
          <h2 className="mt-3 text-[2rem] font-semibold tracking-[-0.03em] text-white">Risk Forecast</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#9ca3af]">Past 7 days of actual ITS scores plus a 48-hour forward view with estimated confidence intervals, breach timing, and directional risk momentum.</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#151726] px-4 py-3 text-right shadow-[0_10px_30px_rgba(0,0,0,0.18)]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/45">Last Updated</p>
          <p className="mt-1 text-sm font-medium text-white">{lastUpdated ? new Date(lastUpdated).toLocaleString() : 'Loading...'}</p>
        </div>
      </div>

      <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {breachEmployees.length ? breachEmployees.map((item) => (
          <div key={item.employeeId} className="rounded-[1.5rem] border border-red-500/20 bg-[linear-gradient(145deg,rgba(127,29,29,0.22),rgba(18,18,31,0.96))] p-5 shadow-[0_18px_45px_rgba(127,29,29,0.18)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-base font-semibold text-white">{item.employeeName || item.employeeId}</p>
                <p className="mt-1 text-xs uppercase tracking-[0.18em] text-red-200/70">Employees Trending To Breach</p>
              </div>
              <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${trendTone(item.trendDirection)}`}>{trendCopy(item.trendDirection)}</span>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-3">
                <p className="text-[11px] uppercase tracking-[0.18em] text-white/40">Current</p>
                <p className="mt-1 text-2xl font-semibold text-white">{Number(item.currentScore || 0).toFixed(2)}</p>
              </div>
              <div className="rounded-2xl border border-red-400/20 bg-red-500/10 px-3 py-3">
                <p className="text-[11px] uppercase tracking-[0.18em] text-red-200/70">Peak Forecast</p>
                <p className="mt-1 text-2xl font-semibold text-red-200">{Number(item.peakPredictedScore || 0).toFixed(2)}</p>
              </div>
            </div>
            <p className="mt-4 text-sm text-red-100/90">Estimated breach: {formatRelativeBreach(item.estimatedBreachAt)}</p>
            <Button className="mt-4 rounded-xl bg-[#1f2235] text-white hover:bg-[#2b3150]" onClick={() => navigate(`/admin/app/employees/${encodeURIComponent(item.employeeId)}`)}>Watch Employee</Button>
          </div>
        )) : (
          <div className="relative overflow-hidden rounded-[1.5rem] border border-emerald-400/15 bg-[linear-gradient(135deg,rgba(16,185,129,0.12),rgba(18,18,31,0.96))] p-6 text-sm text-[#c5d4cd] md:col-span-2 xl:col-span-3">
            <div className="absolute -right-12 -top-12 h-32 w-32 rounded-full bg-emerald-400/10 blur-2xl" />
            <div className="relative flex items-start gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-400/20 bg-emerald-500/10 text-xl text-emerald-200">🛡️</div>
              <div>
                <p className="text-base font-semibold text-white">No imminent forecast breach</p>
                <p className="mt-1 max-w-3xl text-sm leading-6 text-[#a7b2ad]">No employees are currently forecast to breach in the next 48 hours. The predictive model is still watching for rising momentum, confidence-band expansion, and threshold drift.</p>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={forecasts.length ? selectedEmployeeId : ''}
            onChange={(event) => setSelectedEmployeeId(event.target.value)}
            disabled={!forecasts.length}
            className="rounded-xl border border-white/10 bg-[#1a1a26] px-4 py-2.5 text-sm text-white outline-none disabled:cursor-not-allowed disabled:text-white/40"
          >
            {forecasts.length ? (
              forecasts.map((item) => <option key={item.employeeId} value={item.employeeId}>{item.employeeName || item.employeeId}</option>)
            ) : (
              <option value="">No forecast data available</option>
            )}
          </select>
          {selected ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${trendTone(selected.trendDirection)}`}>{trendCopy(selected.trendDirection)}</span>
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-semibold text-white/75">Peak {Number(selected.peakPredictedScore || 0).toFixed(2)}</span>
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-semibold text-white/75">{selected.willBreachThreshold ? formatRelativeBreach(selected.estimatedBreachAt) : 'No breach forecast'}</span>
            </div>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#8b8da0]">
          <span className="rounded-full border border-blue-400/20 bg-blue-500/10 px-3 py-1">Historical</span>
          <span className="rounded-full border border-orange-400/20 bg-orange-500/10 px-3 py-1">Forecast</span>
          <span className="rounded-full border border-orange-300/10 bg-orange-200/5 px-3 py-1">Confidence</span>
          <span className="rounded-full border border-red-400/20 bg-red-500/10 px-3 py-1">Threshold</span>
        </div>
      </div>
      <div className="relative overflow-hidden rounded-[1.5rem] border border-white/10 bg-[linear-gradient(180deg,#0f1018,#111321)] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-sky-500/5 to-transparent" />
        {forecasts.length ? (
          <div ref={containerRef} className="h-[360px] w-full overflow-hidden rounded-[1.1rem] border border-white/8 bg-[#0f1018]" />
        ) : (
          <div className="flex h-[360px] w-full items-center justify-center rounded-[1.1rem] border border-dashed border-white/10 bg-[#0f1018] text-sm text-white/45">
            Forecast chart will appear once employee forecast data is available.
          </div>
        )}
      </div>

      <div className="mt-6 overflow-hidden rounded-[1.5rem] border border-white/10 bg-[#151623] shadow-[0_18px_48px_rgba(0,0,0,0.18)]">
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
              {forecasts.length ? forecasts.map((item, index) => {
                const peak = Number(item.peakPredictedScore || 0)
                const peakTone = peak >= 0.7 ? 'bg-red-500/20 text-red-300' : peak >= 0.5 ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/20 text-emerald-300'
                return (
                  <tr key={item.employeeId} className={`${index % 2 === 0 ? 'bg-[#171826]' : 'bg-[#12131f]'} transition-colors hover:bg-[#1b1d2c]`}>
                    <td className="px-4 py-3 text-white">{item.employeeName || item.employeeId}</td>
                    <td className="px-4 py-3 text-white">{Number(item.currentScore || 0).toFixed(2)}</td>
                    <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${peakTone}`}>{peak.toFixed(2)}</span></td>
                    <td className="px-4 py-3"><span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${trendTone(item.trendDirection)}`}>{trendCopy(item.trendDirection)}</span></td>
                    <td className="px-4 py-3 text-[#9ca3af]">{item.estimatedBreachAt ? formatRelativeBreach(item.estimatedBreachAt) : 'None'}</td>
                    <td className="px-4 py-3"><Button variant="outline" className="rounded-xl border-white/10 bg-transparent hover:bg-white/[0.04]" onClick={() => navigate(`/admin/app/employees/${encodeURIComponent(item.employeeId)}`)}>Watch</Button></td>
                  </tr>
                )
              }) : (
                <tr className="bg-[#12131f]">
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-white/45">
                    No forecast rows yet. As score history builds, employee forecasts will appear here automatically.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
