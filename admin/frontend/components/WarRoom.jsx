import React from 'react'
import { useNavigate } from 'react-router-dom'
import { createChart, LineStyle } from 'lightweight-charts'
import { adminApi } from '@/lib/api'

const THREAT_COLORS = {
  CRITICAL: '#ef4444',
  HIGH: '#f97316',
  ELEVATED: '#eab308',
  NORMAL: '#22c55e',
}

const FORECAST_COLORS = ['#ef4444', '#f97316', '#eab308', '#a855f7', '#3b82f6']

function formatTime(ts) {
  if (!ts) return '--:--:--'
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}

function formatClock(ts) {
  if (!ts) return '--'
  return new Date(ts).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

function scoreColor(score) {
  const value = Number(score || 0)
  if (value >= 0.7) return '#ef4444'
  if (value >= 0.45) return '#f97316'
  return '#22c55e'
}

function scoreBar(score) {
  const filled = Math.max(0, Math.min(10, Math.round(Number(score || 0) * 10)))
  return `${'█'.repeat(filled)}${'░'.repeat(10 - filled)}`
}

function getEmployeeInitials(name = '') {
  return String(name || 'NA')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'NA'
}

function getTopBoost(employee = {}) {
  const boosts = [
    ['Phone', Number(employee?.phoneBoost || 0)],
    ['Pose', Number(employee?.headPoseBoost || 0)],
    ['Collude', Number(employee?.collusionBoost || 0)],
    ['0-Day', Number(employee?.zeroDayBoost || 0)],
    ['DNA', Number(employee?.dnaBoost || 0)],
    ['Browser', Number(employee?.browserExfilBoost || 0)],
  ].sort((a, b) => b[1] - a[1])
  return boosts[0]?.[1] > 0 ? boosts[0] : null
}

function getEmployeeSignals(employee = {}) {
  const icons = []
  if (String(employee?.phoneDetection?.riskLabel || 'CLEAR') !== 'CLEAR') icons.push('📱')
  if (String(employee?.headPose?.postureLabel || '') === 'HEAD_DOWN') icons.push('👇')
  if (Number(employee?.collusionBoost || 0) > 0) icons.push('🔗')
  if (employee?.dnaResult?.isMatch === false) icons.push('🧬')
  if (String(employee?.browserExfil?.exfilRisk || 'CLEAR') !== 'CLEAR') icons.push('📤')
  if (employee?.zeroDayResult?.isAnomaly === true) icons.push('⚠️')
  return icons
}

function getStatusBadge(employee = {}) {
  const score = Number(employee?.itsScoreFinal || 0)
  if (score >= 0.7) return '🔴 BREACH'
  if (score >= 0.45) return '🟠 ELEVATED'
  if (score < 0.45) return '🟢 NORMAL'
  if (employee?.isLocked) return '🔒 LOCKED'
  if (employee?.isOffHours) return '💤 OFF-HOURS'
  return '—'
}

function sortEmployees(employees = [], sortBy = 'itsScoreFinal', direction = 'desc', forecastMap = new Map()) {
  const factor = direction === 'asc' ? 1 : -1
  return [...employees].sort((a, b) => {
    let left = a?.[sortBy]
    let right = b?.[sortBy]
    if (sortBy === 'employeeName') {
      left = String(a?.employeeName || '')
      right = String(b?.employeeName || '')
      return left.localeCompare(right) * factor
    }
    if (sortBy === 'topBoost') {
      left = getTopBoost(a)?.[1] || 0
      right = getTopBoost(b)?.[1] || 0
    }
    if (sortBy === 'forecast') {
      left = Number(forecastMap.get(a.employeeId)?.peakPredictedScore || 0)
      right = Number(forecastMap.get(b.employeeId)?.peakPredictedScore || 0)
    }
    if (sortBy === 'signals') {
      left = getEmployeeSignals(a).length
      right = getEmployeeSignals(b).length
    }
    return (Number(left || 0) - Number(right || 0)) * factor
  })
}

async function ensureD3() {
  if (typeof window === 'undefined') return null
  if (window.d3) return window.d3
  await new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-war-room-d3="true"]')
    if (existing) {
      existing.addEventListener('load', () => resolve(true), { once: true })
      existing.addEventListener('error', reject, { once: true })
      return
    }
    const script = document.createElement('script')
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js'
    script.async = true
    script.dataset.warRoomD3 = 'true'
    script.onload = () => resolve(true)
    script.onerror = reject
    document.body.appendChild(script)
  })
  return window.d3 || null
}

async function playAlertBeep(count) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    if (ctx.state === 'suspended') await ctx.resume()
    for (let i = 0; i < count; i += 1) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.frequency.value = 880
      gain.gain.setValueAtTime(0.3, ctx.currentTime + i * 0.3)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.3 + 0.2)
      osc.start(ctx.currentTime + i * 0.3)
      osc.stop(ctx.currentTime + i * 0.3 + 0.2)
    }
  } catch {
    // ignore audio errors
  }
}

function Panel({ title, right, children, className = '', panelRef, accent = '' }) {
  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      className={`panel relative flex min-h-0 flex-col overflow-y-auto rounded-[12px] border border-white/10 bg-[linear-gradient(180deg,rgba(15,15,26,0.98),rgba(11,11,20,0.98))] p-3 outline-none shadow-[0_20px_60px_rgba(0,0,0,0.25)] ${accent} ${className}`}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-white/[0.03] to-transparent" />
      <div className="mb-2 flex items-center justify-between gap-3 border-b border-white/5 pb-1.5">
        <h2 className="relative flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-white/40">
          <span className="inline-block h-[6px] w-[6px] rounded-full bg-cyan-400/70 shadow-[0_0_10px_rgba(34,211,238,0.45)]" />
          {title}
        </h2>
        {right}
      </div>
      {children}
    </section>
  )
}

export default function WarRoom() {
  const navigate = useNavigate()
  const [snapshot, setSnapshot] = React.useState(null)
  const [orgThreat, setOrgThreat] = React.useState(null)
  const [lastUpdated, setLastUpdated] = React.useState(null)
  const [secondsSinceUpdate, setSecondsSinceUpdate] = React.useState(0)
  const [isPresentationMode, setIsPresentationMode] = React.useState(false)
  const [criticalOverlayVisible, setCriticalOverlayVisible] = React.useState(false)
  const [toastQueue, setToastQueue] = React.useState([])
  const [eventItems, setEventItems] = React.useState([])
  const [eventFlashSeverity, setEventFlashSeverity] = React.useState('')
  const [sortBy, setSortBy] = React.useState('itsScoreFinal')
  const [sortDirection, setSortDirection] = React.useState('desc')
  const [clock, setClock] = React.useState(new Date())
  const seenEventIds = React.useRef(new Set())
  const previousThreatLevel = React.useRef(null)
  const initializedEvents = React.useRef(false)
  const threatRingRef = React.useRef(null)
  const forecastChartRef = React.useRef(null)
  const forecastChartInstance = React.useRef(null)
  const rootRef = React.useRef(null)
  const panelRefs = React.useRef({})
  const previousCounterRef = React.useRef({})
  const [pulseCards, setPulseCards] = React.useState({})

  const fetchSnapshot = React.useCallback(async () => {
    const data = await adminApi.warRoomSnapshot()
    setSnapshot(data)
    setLastUpdated(new Date())
    setSecondsSinceUpdate(0)
    if (!orgThreat) {
      setOrgThreat(data?.orgThreat || null)
    }

    const incomingEvents = Array.isArray(data?.eventStream) ? data.eventStream : []
    if (!initializedEvents.current) {
      initializedEvents.current = true
      setEventItems(incomingEvents)
      incomingEvents.forEach((event) => seenEventIds.current.add(event.eventId))
    } else {
      const newEvents = incomingEvents.filter((event) => !seenEventIds.current.has(event.eventId))
      if (newEvents.length) {
        newEvents.forEach((event) => seenEventIds.current.add(event.eventId))
        setEventItems((current) => [...newEvents, ...current].slice(0, 50))
        const highestSeverity = newEvents.find((event) => event.severity === 'CRITICAL') || newEvents.find((event) => event.severity === 'HIGH')
        if (highestSeverity) {
          setEventFlashSeverity(highestSeverity.severity)
          window.setTimeout(() => setEventFlashSeverity(''), 2000)
        }

        newEvents
          .filter((event) => event.severity === 'CRITICAL' || event.severity === 'HIGH')
          .forEach((event) => {
            setToastQueue((current) => [
              {
                id: event.eventId,
                severity: event.severity,
                employeeName: event.employeeName,
                description: event.description,
                employeeId: event.employeeId || '',
                timestamp: Date.now(),
              },
              ...current,
            ].slice(0, 6))
            window.setTimeout(() => {
              setToastQueue((current) => current.filter((toast) => toast.id !== event.eventId))
            }, 5000)
          })

        if (newEvents.some((event) => event.severity === 'CRITICAL')) {
          void playAlertBeep(2)
        } else if (newEvents.some((event) => event.severity === 'HIGH')) {
          void playAlertBeep(1)
        }
      }
    }

    const nextCounter = data?.countermeasures || {}
    const pulseNext = {}
    Object.entries(nextCounter).forEach(([key, value]) => {
      if (typeof value === 'number' && Number(value) > Number(previousCounterRef.current?.[key] || 0)) {
        pulseNext[key] = true
        window.setTimeout(() => {
          setPulseCards((current) => ({ ...current, [key]: false }))
        }, 400)
      }
    })
    previousCounterRef.current = nextCounter
    if (Object.keys(pulseNext).length) {
      setPulseCards((current) => ({ ...current, ...pulseNext }))
    }
  }, [orgThreat])

  React.useEffect(() => {
    let active = true
    const run = async () => {
      try {
        const data = await adminApi.warRoomThreatLevel()
        if (!active) return
        setOrgThreat(data)
      } catch {
        // ignore
      }
    }
    void run()
    const interval = window.setInterval(() => void run(), 5000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [])

  React.useEffect(() => {
    let active = true
    const run = async () => {
      try {
        await fetchSnapshot()
      } catch {
        if (!active) return
      }
    }
    void run()
    const interval = window.setInterval(() => void run(), 15000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [fetchSnapshot])

  React.useEffect(() => {
    const tick = window.setInterval(() => setSecondsSinceUpdate((current) => current + 1), 1000)
    const clockTick = window.setInterval(() => setClock(new Date()), 1000)
    return () => {
      window.clearInterval(tick)
      window.clearInterval(clockTick)
    }
  }, [])

  React.useEffect(() => {
    const previous = previousThreatLevel.current
    const next = orgThreat?.organisationThreatLevel || null
    if (previous && previous !== 'CRITICAL' && next === 'CRITICAL') {
      setCriticalOverlayVisible(true)
      window.setTimeout(() => setCriticalOverlayVisible(false), 4000)
      void playAlertBeep(2)
    }
    previousThreatLevel.current = next
  }, [orgThreat])

  React.useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) {
        setIsPresentationMode(false)
      }
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  React.useEffect(() => {
    const handleKey = (event) => {
      if (event.key === 'r' || event.key === 'R') {
        void fetchSnapshot()
      }
      if (event.key === 'f' || event.key === 'F') {
        if (!isPresentationMode) {
          rootRef.current?.requestFullscreen?.().catch(() => {})
          setIsPresentationMode(true)
        }
      }
      if (/^[1-7]$/.test(event.key)) {
        const target = panelRefs.current[event.key]
        target?.focus?.()
        target?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [fetchSnapshot, isPresentationMode])

  React.useEffect(() => {
    let mounted = true
    ensureD3().then((d3) => {
      if (!mounted || !d3 || !threatRingRef.current || !orgThreat) return
      threatRingRef.current.innerHTML = ''
      const width = 240
      const height = 260
      const centerX = 120
      const centerY = 120
      const outerRadius = 100
      const innerRadius = 72
      const svg = d3.select(threatRingRef.current).append('svg').attr('width', width).attr('height', height)
      const group = svg.append('g').attr('transform', `translate(${centerX},${centerY})`)
      const backgroundArc = d3.arc().innerRadius(innerRadius).outerRadius(outerRadius).startAngle(-Math.PI / 2).endAngle((3 * Math.PI) / 2)
      group.append('path').attr('d', backgroundArc()).attr('fill', 'rgba(255,255,255,0.06)')
      const value = Math.max(0, Math.min(1, Number(orgThreat?.averageItsScore || 0)))
      const activeArc = d3.arc().innerRadius(innerRadius).outerRadius(outerRadius).startAngle(-Math.PI / 2)
      const fill = THREAT_COLORS[orgThreat?.organisationThreatLevel] || THREAT_COLORS.NORMAL
      const activePath = group.append('path').datum({ endAngle: -Math.PI / 2 }).attr('fill', fill)
      activePath
        .transition()
        .duration(800)
        .ease(d3.easeCubicInOut)
        .attrTween('d', function () {
          const interpolate = d3.interpolate(this.__data__.endAngle, -Math.PI / 2 + (2 * Math.PI * value))
          return function (t) {
            this.__data__.endAngle = interpolate(t)
            return activeArc({ endAngle: this.__data__.endAngle })
          }
        })

      svg
        .append('text')
        .attr('x', centerX)
        .attr('y', centerY - 8)
        .attr('text-anchor', 'middle')
        .attr('fill', fill)
        .style('font-size', '18px')
        .style('font-weight', '700')
        .text(orgThreat?.organisationThreatLevel || 'NORMAL')

      svg
        .append('text')
        .attr('x', centerX)
        .attr('y', centerY + 16)
        .attr('text-anchor', 'middle')
        .attr('fill', 'rgba(255,255,255,0.7)')
        .style('font-size', '13px')
        .text(`Avg: ${Number(orgThreat?.averageItsScore || 0).toFixed(2)}`)

      svg
        .append('text')
        .attr('x', centerX)
        .attr('y', centerY + 36)
        .attr('text-anchor', 'middle')
        .attr('fill', 'rgba(255,255,255,0.5)')
        .style('font-size', '11px')
        .text(`${Number(orgThreat?.criticalCount || 0)}C | ${Number(orgThreat?.highCount || 0)}H`)
    })
    return () => {
      mounted = false
    }
  }, [orgThreat])

  React.useEffect(() => {
    if (!forecastChartRef.current) return
    if (forecastChartInstance.current) {
      forecastChartInstance.current.remove()
      forecastChartInstance.current = null
    }
    const chart = createChart(forecastChartRef.current, {
      width: forecastChartRef.current.clientWidth || 320,
      height: 140,
      layout: { background: { color: 'transparent' }, textColor: 'rgba(255,255,255,0.35)' },
      grid: { vertLines: { color: 'rgba(255,255,255,0.05)' }, horzLines: { color: 'rgba(255,255,255,0.05)' } },
      rightPriceScale: { borderVisible: false },
      leftPriceScale: { visible: false },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
      handleScroll: false,
      handleScale: false,
      crosshair: { vertLine: { visible: false }, horzLine: { visible: false } },
    })
    forecastChartInstance.current = chart
    const items = (snapshot?.forecast?.items || []).filter((item) => Number(item?.currentScore || 0) >= 0.45)
    items.slice(0, 5).forEach((item, index) => {
      const series = chart.addLineSeries({
        color: FORECAST_COLORS[index % FORECAST_COLORS.length],
        lineWidth: 2,
      })
      series.setData((item?.forecast || []).map((point) => ({
        time: Math.floor(new Date(point.timestamp).getTime() / 1000),
        value: Number(point.predictedScore || 0),
      })))
    })
    const threshold = chart.addLineSeries({
      color: 'rgba(239,68,68,0.5)',
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
    })
    const thresholdPoints = (snapshot?.forecast?.items?.[0]?.forecast || []).map((point) => ({
      time: Math.floor(new Date(point.timestamp).getTime() / 1000),
      value: 0.7,
    }))
    threshold.setData(thresholdPoints)

    const handleResize = () => chart.applyOptions({ width: forecastChartRef.current?.clientWidth || 320 })
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
      chart.remove()
      forecastChartInstance.current = null
    }
  }, [snapshot])

  const employees = snapshot?.employees || []
  const forecastItems = snapshot?.forecast?.items || []
  const forecastMap = React.useMemo(
    () => new Map(forecastItems.map((item) => [item.employeeId, item])),
    [forecastItems],
  )
  const sortedEmployees = React.useMemo(
    () => sortEmployees(employees, sortBy, sortDirection, forecastMap),
    [employees, sortBy, sortDirection, forecastMap],
  )

  const rootClass = isPresentationMode ? 'presentation-mode' : ''
  const threatColor = THREAT_COLORS[orgThreat?.organisationThreatLevel] || THREAT_COLORS.NORMAL

  const handleSort = (column) => {
    if (sortBy === column) {
      setSortDirection((current) => (current === 'desc' ? 'asc' : 'desc'))
    } else {
      setSortBy(column)
      setSortDirection(column === 'employeeName' ? 'asc' : 'desc')
    }
  }

  return (
    <div ref={rootRef} className={`relative -m-6 h-[calc(100vh-4rem)] overflow-hidden bg-[radial-gradient(circle_at_top_left,rgba(59,130,246,0.08),transparent_18%),radial-gradient(circle_at_top_right,rgba(239,68,68,0.08),transparent_18%),#0a0a0f] text-white ${rootClass}`}>
      {!isPresentationMode ? (
        <div className="flex h-12 items-center justify-between border-b border-white/5 bg-black/10 px-4 backdrop-blur-sm">
          <div className="flex items-center gap-3">
            <span className="text-lg drop-shadow-[0_0_12px_rgba(239,68,68,0.5)]">⚔️</span>
            <div className="text-sm font-bold tracking-[0.25em] text-white">ADMIN VIEW</div>
          </div>
          <button
            type="button"
            onClick={() => {
              rootRef.current?.requestFullscreen?.().catch(() => {})
              setIsPresentationMode(true)
            }}
            className="rounded-md border border-white/15 bg-white/[0.03] px-3 py-1 text-xs text-white/70 transition hover:border-cyan-300/35 hover:bg-cyan-400/10 hover:text-white"
          >
            ⛶ PRESENT
          </button>
        </div>
      ) : null}

      {isPresentationMode ? (
        <>
          <div className="fixed inset-x-0 top-0 z-[1000] flex h-10 items-center justify-between px-5">
            <div className="text-[13px] tracking-[0.24em] text-white/40">ADMIN VIEW — LIVE THREAT INTELLIGENCE</div>
            <div className="font-mono text-[13px] text-white/40">{formatClock(clock)}</div>
          </div>
          <div className="pointer-events-none fixed inset-0 z-[999] bg-[repeating-linear-gradient(0deg,transparent,transparent_2px,rgba(0,0,0,0.03)_2px,rgba(0,0,0,0.03)_4px)]" />
          <div className="pointer-events-none fixed bottom-3 right-4 z-[1000] text-[10px] text-white/20">ESC to exit presentation</div>
        </>
      ) : null}

      <div className={`war-room-grid h-[calc(100vh-48px)] overflow-hidden p-4 ${isPresentationMode ? 'pt-12' : ''}`} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gridTemplateRows: 'auto auto auto', gap: 12 }}>
        <Panel
          title="Organisation Threat Level"
          panelRef={(node) => { panelRefs.current['1'] = node }}
          accent={orgThreat?.organisationThreatLevel === 'CRITICAL' ? 'animate-[criticalPanelPulse_2s_infinite] border-red-500 shadow-[0_0_20px_rgba(239,68,68,0.3)]' : ''}
          className="md:[grid-column:1] md:[grid-row:1]"
        >
          <div className="flex flex-1 flex-col items-center justify-center">
            <div ref={threatRingRef} className="h-[260px] w-[240px]" />
            <div className="mt-2 rounded-full border border-white/8 bg-white/[0.02] px-4 py-1.5 text-center text-[11px] text-white/40">
              ELEVATED: {Number(orgThreat?.elevatedCount || 0)} &nbsp; NORMAL: {Number(orgThreat?.normalCount || 0)}
            </div>
          </div>
        </Panel>

        <Panel
          title="Live Employee Threat Heatmap"
          right={<span className="text-[11px] text-white/35">Last updated: {secondsSinceUpdate}s ago</span>}
          panelRef={(node) => { panelRefs.current['2'] = node }}
          className="md:[grid-column:2/4] md:[grid-row:1]"
        >
          <div className="grid flex-1 grid-cols-1 gap-2 p-1 sm:grid-cols-2 lg:grid-cols-4">
            {employees.map((employee, index) => {
              const score = Number(employee?.itsScoreFinal || 0)
              const bg =
                score >= 0.85 ? '#7f1d1d' :
                  score >= 0.7 ? '#7c2d12' :
                    score >= 0.55 ? '#713f12' :
                      score >= 0.4 ? '#1a2e05' : '#052e16'
              const isRightHalf = index % 4 >= 2
              const isBottomRow = index >= Math.max(0, employees.length - 4)
              const tooltipPosition = `${isRightHalf ? 'right-full mr-2' : 'left-full ml-2'} ${isBottomRow ? 'bottom-0' : 'top-0'}`
              const signals = getEmployeeSignals(employee)
              return (
                <button
                  key={employee.employeeId}
                  type="button"
                  onClick={() => navigate(`/admin/app/employees/${encodeURIComponent(employee.employeeId)}`)}
                  className={`group relative flex h-[90px] cursor-pointer flex-col items-center justify-between rounded-[10px] border border-white/10 px-2 py-2 text-center transition-[background-color,box-shadow,transform] duration-500 hover:-translate-y-0.5 ${score >= 0.85 ? 'animate-[criticalPulse_1.5s_infinite]' : ''}`}
                  style={{ background: bg }}
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/15 text-[13px] font-bold shadow-[0_4px_14px_rgba(0,0,0,0.2)]">{getEmployeeInitials(employee.employeeName)}</span>
                  <span className="max-w-full truncate text-[10px] text-white/70">{employee.employeeName}</span>
                  <span className="font-mono text-sm font-bold text-white">{score.toFixed(2)}</span>
                  <span className="min-h-[14px] text-[11px] tracking-[0.08em]">{signals.join(' ')}</span>

                  <div className={`pointer-events-none absolute z-[100] hidden min-w-[180px] rounded-md border border-white/20 bg-[#1a1a2e] p-3 text-left text-xs group-hover:block ${tooltipPosition}`}>
                    <div className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 font-mono text-white/80">
                      <span className="text-white/55">RF Base</span><span>{Number(employee?.itsScoreRaw || 0).toFixed(3)}</span>
                      <span className="text-white/55">Phone</span><span>+{Number(employee?.phoneBoost || 0).toFixed(3)}</span>
                      <span className="text-white/55">Head Pose</span><span>+{Number(employee?.headPoseBoost || 0).toFixed(3)}</span>
                      <span className="text-white/55">Zero-Day</span><span>+{Number(employee?.zeroDayBoost || 0).toFixed(3)}</span>
                      <span className="text-white/55">DNA</span><span>+{Number(employee?.dnaBoost || 0).toFixed(3)}</span>
                      <span className="text-white/55">Browser</span><span>+{Number(employee?.browserExfilBoost || 0).toFixed(3)}</span>
                      <span className="text-white/55">Collusion</span><span>+{Number(employee?.collusionBoost || 0).toFixed(3)}</span>
                    </div>
                    <div className="my-2 border-t border-white/10" />
                    <div className="grid grid-cols-[1fr_auto] font-mono text-white">
                      <span>FINAL</span><span>{score.toFixed(3)}</span>
                    </div>
                  </div>
                </button>
              )
            })}
            {!employees.length ? (
              <div className="col-span-full flex min-h-[160px] items-center justify-center rounded-lg border border-dashed border-white/10 text-sm text-white/40">
                No active employees in the last 10 minutes.
              </div>
            ) : null}
          </div>
        </Panel>

        <Panel
          title="Global Event Stream"
          panelRef={(node) => { panelRefs.current['3'] = node }}
          accent={eventFlashSeverity === 'CRITICAL' ? 'border-red-500' : eventFlashSeverity === 'HIGH' ? 'border-orange-500' : ''}
          className="md:[grid-column:4] md:[grid-row:1]"
        >
          <div className="flex-1 overflow-y-auto">
            {eventItems.map((event) => {
              const severityClass =
                event.severity === 'CRITICAL' ? 'bg-[#ef4444] text-white' :
                  event.severity === 'HIGH' ? 'bg-[#f97316] text-white' :
                    event.severity === 'MEDIUM' ? 'bg-[#eab308] text-black' :
                      'bg-white/10 text-white/55'
              return (
                <div key={event.eventId} className="flex items-start gap-2 border-b border-white/5 px-1 py-2 text-xs">
                  <div className="whitespace-nowrap font-mono text-[11px] text-white/35">{formatTime(event.timestamp)}</div>
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${severityClass}`}>{event.severity}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-white">{event.employeeName || 'System'}</div>
                    <span className="block text-[11px] text-white/55">{event.description}</span>
                  </div>
                  <div className="font-mono text-[12px]" style={{ color: scoreColor(event.itsScore) }}>
                    {Number(event.itsScore || 0).toFixed(2)}
                  </div>
                </div>
              )
            })}
            {!eventItems.length ? (
              <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-3 py-10 text-center">
                <div className="text-3xl opacity-55">📡</div>
                <div className="text-sm text-white/45">No recent events.</div>
                <div className="text-[11px] text-white/25">The global stream will populate as new alerts, guard actions, and threat events arrive.</div>
              </div>
            ) : null}
          </div>
        </Panel>

        <Panel
          title="Active Countermeasures"
          panelRef={(node) => { panelRefs.current['4'] = node }}
          className="md:[grid-column:1] md:[grid-row:2]"
        >
          <div className="grid flex-1 grid-cols-2 grid-rows-3 gap-2">
            {[
              { key: 'locksTriggered', icon: '🔒', label: 'Locks Triggered', subtitle: 'last 30 min', value: snapshot?.countermeasures?.locksTriggered ?? 0, color: Number(snapshot?.countermeasures?.locksTriggered || 0) > 0 ? '#ef4444' : 'rgba(255,255,255,0.3)' },
              { key: 'shutdownsTriggered', icon: '⚡', label: 'Shutdowns', subtitle: 'last 30 min', value: snapshot?.countermeasures?.shutdownsTriggered ?? 0, color: Number(snapshot?.countermeasures?.shutdownsTriggered || 0) > 0 ? '#7f1d1d' : 'rgba(255,255,255,0.3)' },
              { key: 'emailAlertsSent', icon: '📧', label: 'Alerts Sent', subtitle: 'last 30 min', value: snapshot?.countermeasures?.emailAlertsSent ?? 0, color: Number(snapshot?.countermeasures?.emailAlertsSent || 0) > 0 ? '#f97316' : 'rgba(255,255,255,0.3)' },
              { key: 'activeCollusionGroups', icon: '🔗', label: 'Collusion Groups', subtitle: 'unresolved', value: snapshot?.countermeasures?.activeCollusionGroups ?? 0, color: Number(snapshot?.countermeasures?.activeCollusionGroups || 0) > 0 ? '#a855f7' : 'rgba(255,255,255,0.3)' },
              { key: 'guardMode', icon: '🛡️', label: 'Guard Mode', subtitle: '', value: snapshot?.systemHealth?.guardMode?.isCurrentlyActive ? (snapshot?.systemHealth?.guardMode?.manualOverrideActive ? 'ACTIVE (Manual)' : 'ACTIVE (Auto)') : 'INACTIVE', color: snapshot?.systemHealth?.guardMode?.isCurrentlyActive ? '#22c55e' : 'rgba(255,255,255,0.3)' },
              { key: 'threatsToday', icon: '🎯', label: 'Threats Today', subtitle: 'today', value: snapshot?.countermeasures?.threatsToday ?? 0, color: Number(snapshot?.countermeasures?.threatsToday || 0) > 0 ? '#ef4444' : 'rgba(255,255,255,0.3)' },
            ].map((card) => (
              <div
                key={card.key}
                className={`flex flex-col items-center justify-center rounded-[10px] border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.035),rgba(255,255,255,0.02))] p-3 ${pulseCards[card.key] ? 'animate-[cardPulse_0.4s_ease]' : ''}`}
              >
                <div className="text-center text-[11px] text-white/40">{card.icon} {card.label}</div>
                <div className="mt-2 font-mono text-[28px] font-bold" style={{ color: card.color }}>
                  {typeof card.value === 'number' ? card.value : card.value}
                </div>
                {card.subtitle ? <div className="mt-1 text-[11px] text-white/35">{card.subtitle}</div> : null}
              </div>
            ))}
          </div>
        </Panel>

        <Panel
          title="Employee Risk Table"
          panelRef={(node) => { panelRefs.current['5'] = node }}
          className="md:[grid-column:2/4] md:[grid-row:2]"
        >
          <div className="grid grid-cols-[2fr_1fr_1fr_1.2fr_1fr_0.8fr_1fr] gap-1 px-1 pb-2 text-[10px] uppercase tracking-[0.12em] text-white/30">
            {[
              ['employeeName', 'Employee'],
              ['itsScoreFinal', 'ITS Score'],
              ['itsScoreRaw', 'RF Base'],
              ['topBoost', 'Top Boost'],
              ['signals', 'Signals'],
              ['forecast', 'Forecast'],
              ['status', 'Status'],
            ].map(([key, label]) => (
              <button key={key} type="button" onClick={() => handleSort(key)} className="text-left">
                {label} {sortBy === key ? (sortDirection === 'desc' ? '↓' : '↑') : ''}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto">
            {sortedEmployees.map((employee) => {
              const score = Number(employee?.itsScoreFinal || 0)
              const topBoost = getTopBoost(employee)
              const forecast = forecastMap.get(employee.employeeId)
              const trend =
                forecast?.trendDirection === 'RISING' ? { icon: '↑', color: '#ef4444' } :
                  forecast?.trendDirection === 'FALLING' ? { icon: '↓', color: '#22c55e' } :
                    { icon: '→', color: 'rgba(255,255,255,0.4)' }
              return (
                <button
                  key={employee.employeeId}
                  type="button"
                  onClick={() => navigate(`/admin/app/employees/${encodeURIComponent(employee.employeeId)}`)}
                  className="grid w-full grid-cols-[2fr_1fr_1fr_1.2fr_1fr_0.8fr_1fr] gap-1 border-b border-white/5 px-1 py-2 text-left text-xs hover:bg-white/[0.03]"
                >
                  <div className="truncate font-semibold text-white">{employee.employeeName}</div>
                  <div>
                    <div className="font-mono" style={{ color: scoreColor(score) }}>{score.toFixed(2)}</div>
                    <div className="font-mono text-[9px]" style={{ color: scoreColor(score) }}>{scoreBar(score)}</div>
                  </div>
                  <div className="font-mono text-white/55">{Number(employee?.itsScoreRaw || 0).toFixed(2)}</div>
                  <div className="text-[#f97316]">{topBoost ? `${topBoost[0]} +${Number(topBoost[1]).toFixed(2)}` : <span className="text-white/35">—</span>}</div>
                  <div className="text-[13px]">{getEmployeeSignals(employee).join(' ')}</div>
                  <div>
                    <div style={{ color: trend.color }}>{trend.icon}</div>
                    <div className="text-[10px] text-white/50">{Number(forecast?.peakPredictedScore || 0).toFixed(2)}</div>
                  </div>
                  <div className="text-[11px]">{getStatusBadge(employee)}</div>
                </button>
              )
            })}
            {!sortedEmployees.length ? <div className="py-10 text-center text-sm text-white/35">No active employees to show.</div> : null}
          </div>
          <div className="pt-2 text-[11px] text-white/30">Showing {sortedEmployees.length} active employees</div>
        </Panel>

        <Panel
          title="48-Hour Risk Forecast"
          panelRef={(node) => { panelRefs.current['6'] = node }}
          className="md:[grid-column:4] md:[grid-row:2]"
        >
          <div className="flex flex-1 flex-col gap-4">
            <div className="border-b border-white/5 pb-3">
              <div className="text-[10px] tracking-[0.2em] text-white/30">TRENDING TO BREACH</div>
              {Number(snapshot?.forecast?.employeesBreachingIn24h || 0) === 0 ? (
                <div className="mt-3 rounded-lg border border-emerald-400/15 bg-emerald-500/5 px-3 py-3 text-sm text-[#22c55e]">✓ No employees forecast to breach</div>
              ) : (
                <div className="mt-3 space-y-3">
                  {forecastItems.filter((item) => item?.willBreachThreshold).slice(0, 4).map((item) => {
                    const hoursUntil = Math.max(1, Math.round((new Date(item.estimatedBreachAt).getTime() - Date.now()) / (1000 * 60 * 60)))
                    return (
                      <div key={item.employeeId} className="rounded-md border border-red-500/15 bg-red-500/5 p-3">
                        <div className="text-sm text-red-200">{item.employeeName || item.employeeId} {Number(item.currentScore || 0).toFixed(2)} → {Number(item.peakPredictedScore || 0).toFixed(2)}</div>
                        <div className="mt-1 text-[11px] text-red-300/70">in ~{hoursUntil}h</div>
                      </div>
                    )
                  })}
                </div>
              )}
              <div className="mt-4 rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2 text-[11px] text-white/50">
                Highest risk: {snapshot?.forecast?.highestRiskEmployee?.name || '—'} → {Number(snapshot?.forecast?.highestRiskEmployee?.peakPredictedScore || 0).toFixed(2)}
              </div>
            </div>
            <div ref={forecastChartRef} className="min-h-[140px] flex-1" />
          </div>
        </Panel>

        <Panel
          title="System Health"
          panelRef={(node) => { panelRefs.current['7'] = node }}
          className="md:[grid-column:1/5] md:[grid-row:3] overflow-visible"
        >
          <div className="flex flex-wrap items-center gap-4 px-1 py-1 text-[11px]">
            <div className="inline-flex items-center gap-2">
              <span className={`h-[7px] w-[7px] rounded-full ${snapshot?.systemHealth?.randomForestOnline ? 'bg-[#22c55e]' : 'bg-[#ef4444]'}`} />
              <span className="text-white/75">Random Forest</span>
              <span className="font-mono text-white/45">{snapshot?.systemHealth?.randomForestOnline ? 'ONLINE' : 'OFFLINE'}</span>
            </div>
            <div className="h-8 w-px bg-white/10" />
            <div className="inline-flex items-center gap-2">
              <span className={`h-[7px] w-[7px] rounded-full ${snapshot?.systemHealth?.isolationForestStatus?.modelExists ? 'bg-[#22c55e]' : 'bg-[#eab308]'}`} />
              <span className="text-white/75">Isolation Forest</span>
              <span className="font-mono text-white/45">{snapshot?.systemHealth?.isolationForestStatus?.modelExists ? 'ONLINE' : 'TRAINING'}</span>
            </div>
            <div className="inline-flex items-center gap-2">
              <span className="h-[7px] w-[7px] rounded-full bg-[#22c55e]" />
              <span className="text-white/75">CatBoost</span>
              <span className="font-mono text-white/45">ONLINE</span>
            </div>
            <div className="inline-flex items-center gap-2">
              <span className="h-[7px] w-[7px] rounded-full bg-[#22c55e]" />
              <span className="text-white/75">DNA Profiles</span>
              <span className="font-mono text-white/45">{Number(snapshot?.systemHealth?.dnaProfilesEnrolled || 0)} enrolled</span>
            </div>

            <div className="h-8 w-px bg-white/10" />
            <div className="inline-flex items-center gap-2">
              <span className={`h-[7px] w-[7px] rounded-full ${snapshot?.systemHealth?.geminiVision?.status === 'ONLINE' ? 'bg-[#22c55e]' : 'bg-[#eab308]'}`} />
              <span className="text-white/75">Gemini Vision</span>
              <span className="font-mono text-white/45">{snapshot?.systemHealth?.geminiVision?.status || 'DEGRADED'}</span>
            </div>
            <div className="inline-flex items-center gap-2">
              <span className={`h-[7px] w-[7px] rounded-full ${snapshot?.systemHealth?.groqLlm?.status === 'ONLINE' ? 'bg-[#22c55e]' : 'bg-[#eab308]'}`} />
              <span className="text-white/75">Groq LLM</span>
              <span className="font-mono text-white/45">{snapshot?.systemHealth?.groqLlm?.status || 'DEGRADED'}</span>
            </div>

            <div className="h-8 w-px bg-white/10" />
            <div className="inline-flex items-center gap-2"><span className="h-[7px] w-[7px] rounded-full bg-[#22c55e]" /><span className="text-white/75">MongoDB</span><span className="font-mono text-white/45">CONNECTED</span></div>
            <div className="inline-flex items-center gap-2"><span className="h-[7px] w-[7px] rounded-full bg-[#22c55e]" /><span className="text-white/75">Inngest</span><span className="font-mono text-white/45">ACTIVE</span></div>
            <div className="inline-flex items-center gap-2"><span className="h-[7px] w-[7px] rounded-full bg-[#22c55e]" /><span className="text-white/75">Email</span><span className="font-mono text-white/45">CONNECTED</span></div>

            <div className="h-8 w-px bg-white/10" />
            <div className="inline-flex items-center gap-2 text-white/75">Active Sessions: <span className="font-mono text-white/45">{employees.length}</span></div>
            <div className="inline-flex items-center gap-2 text-white/75">Scores Today: <span className="font-mono text-white/45">{Number(snapshot?.systemHealth?.totalScoresToday || 0)}</span></div>
            <div className="inline-flex items-center gap-2 text-white/75">Alerts Today: <span className="font-mono text-white/45">{Number(snapshot?.systemHealth?.totalAlertsToday || 0)}</span></div>
            <div className="inline-flex items-center gap-2 text-white/75">Reports: <span className="font-mono text-white/45">{Number(snapshot?.systemHealth?.totalReportsGenerated || 0)}</span></div>

            <div className="h-8 w-px bg-white/10" />
            <div className="inline-flex items-center gap-2 text-white/75">
              Guard Mode:
              <span className="font-mono" style={{ color: snapshot?.systemHealth?.guardMode?.isCurrentlyActive ? '#22c55e' : 'rgba(255,255,255,0.4)' }}>
                {snapshot?.systemHealth?.guardMode?.label || 'INACTIVE'}
              </span>
            </div>
            <div className="inline-flex items-center gap-2 text-white/75">
              Office Hours:
              <span className="font-mono text-white/45">{snapshot?.systemHealth?.guardMode?.officeHoursStart || '09:00'} – {snapshot?.systemHealth?.guardMode?.officeHoursEnd || '19:00'}</span>
            </div>
          </div>
        </Panel>
      </div>

      {criticalOverlayVisible ? (
        <div className="pointer-events-none fixed inset-0 z-[2000] flex flex-col items-center justify-center gap-4 bg-[rgba(127,29,29,0.85)]">
          <div className="text-7xl">⚠</div>
          <div className="text-[28px] font-bold tracking-[0.25em] text-white">CRITICAL THREAT LEVEL DETECTED</div>
          <div className="text-base text-white/70">Multiple employees breaching threshold</div>
          <div className="text-sm text-white/50">Automated countermeasures engaged</div>
        </div>
      ) : null}

      <div className="fixed right-4 top-[60px] z-[1500] flex flex-col gap-2">
        {toastQueue.map((toast) => (
          <div key={toast.id} className={`flex min-w-[280px] max-w-[360px] items-start justify-between gap-3 rounded-md border px-3 py-2 ${toast.severity === 'CRITICAL' ? 'border-red-500/50 bg-[#7f1d1d]' : 'border-orange-500/50 bg-[#7c2d12]'}`}>
            <div>
              <div className="font-semibold text-white">{toast.employeeName || 'System'}</div>
              <div className="text-xs text-white/75">{toast.description}</div>
            </div>
            <button type="button" onClick={() => navigate(`/admin/app/employees/${encodeURIComponent(toast.employeeId || '')}`)} className="text-[11px] text-white/70">
              View →
            </button>
          </div>
        ))}
      </div>

      {!isPresentationMode ? (
        <div className="fixed bottom-1 left-1/2 z-20 -translate-x-1/2 text-[10px] text-white/15">R — Refresh  |  F — Present  |  1-7 — Focus Panel</div>
      ) : null}

      <style>{`
        @keyframes criticalPanelPulse {
          0%, 100% { box-shadow: 0 0 20px rgba(239,68,68,0.3); }
          50% { box-shadow: 0 0 40px rgba(239,68,68,0.6); }
        }
        @keyframes criticalPulse {
          0%, 100% { box-shadow: 0 0 8px rgba(239,68,68,0.4); }
          50% { box-shadow: 0 0 24px rgba(239,68,68,0.8), 0 0 48px rgba(239,68,68,0.3); }
        }
        @keyframes cardPulse {
          0% { transform: scale(1); }
          50% { transform: scale(1.06); }
          100% { transform: scale(1); }
        }
        .presentation-mode { font-size: 115%; }
        .presentation-mode .panel { border-color: rgba(255,255,255,0.15); }
        @media (max-width: 767px) {
          .war-room-grid {
            grid-template-columns: 1fr !important;
            grid-template-rows: auto !important;
            height: calc(100vh - 48px);
          }
          .war-room-grid .panel {
            grid-column: 1 !important;
            grid-row: auto !important;
          }
        }
      `}</style>
    </div>
  )
}
