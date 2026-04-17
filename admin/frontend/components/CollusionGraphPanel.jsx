import React from 'react'
import { adminApi } from '@/lib/api'

const D3_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/d3/7.8.5/d3.min.js'

function getNodeColor(score) {
  if (score >= 0.7) return '#ef4444'
  if (score >= 0.45) return '#f59e0b'
  return '#22c55e'
}

function getEdgeColor(score) {
  if (score >= 0.8) return '#991b1b'
  if (score >= 0.65) return '#f97316'
  return '#eab308'
}

function loadD3() {
  if (typeof window === 'undefined') return Promise.resolve(null)
  if (window.d3) return Promise.resolve(window.d3)

  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${D3_SRC}"]`)
    if (existing) {
      existing.addEventListener('load', () => resolve(window.d3), { once: true })
      existing.addEventListener('error', reject, { once: true })
      return
    }

    const script = document.createElement('script')
    script.src = D3_SRC
    script.async = true
    script.onload = () => resolve(window.d3)
    script.onerror = reject
    document.body.appendChild(script)
  })
}

export default function CollusionGraphPanel() {
  const containerRef = React.useRef(null)
  const [graph, setGraph] = React.useState(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')
  const [tooltip, setTooltip] = React.useState(null)
  const [lastUpdated, setLastUpdated] = React.useState('')

  const loadGraph = React.useCallback(async () => {
    try {
      setError('')
      const response = await adminApi.collusionGraphLatest()
      const snapshot = response?.snapshot || null
      setGraph(snapshot)
      setLastUpdated(snapshot?.timestamp ? new Date(snapshot.timestamp).toLocaleString() : '')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load collusion graph')
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    void loadGraph()
    const id = setInterval(() => void loadGraph(), 60000)
    return () => clearInterval(id)
  }, [loadGraph])

  React.useEffect(() => {
    let cancelled = false

    async function renderGraph() {
      if (!containerRef.current) return
      if (!graph?.nodes?.length || !graph?.edges?.length) {
        containerRef.current.innerHTML = ''
        return
      }

      try {
        const d3 = await loadD3()
        if (!d3 || cancelled || !containerRef.current) return

        const width = containerRef.current.clientWidth || 960
        const height = 480
        containerRef.current.innerHTML = ''

        const nodes = graph.nodes.map((node) => ({ ...node }))
        const edges = graph.edges.map((edge) => ({ ...edge, source: edge.employeeA, target: edge.employeeB }))
        const nodeIds = new Set(nodes.map((node) => node.employeeId))
        const filteredEdges = edges.filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target))

        const svg = d3
          .select(containerRef.current)
          .append('svg')
          .attr('viewBox', `0 0 ${width} ${height}`)
          .attr('class', 'w-full h-[480px] overflow-visible')

        const defs = svg.append('defs')
        const glow = defs.append('filter').attr('id', 'collusion-glow')
        glow.append('feGaussianBlur').attr('stdDeviation', '10').attr('result', 'blur')
        glow.append('feMerge').html('<feMergeNode in="blur" /><feMergeNode in="SourceGraphic" />')

        const groupLayer = svg.append('g')
        const edgeLayer = svg.append('g')
        const labelLayer = svg.append('g')
        const nodeLayer = svg.append('g')

        const simulation = d3
          .forceSimulation(nodes)
          .force('link', d3.forceLink(filteredEdges).id((d) => d.employeeId).distance(150).strength(0.5))
          .force('charge', d3.forceManyBody().strength(-260))
          .force('center', d3.forceCenter(width / 2, height / 2))
          .force('collision', d3.forceCollide().radius((d) => 42 + (Number(d.currentItsScore || 0) * 18)))

        const edgeSelection = edgeLayer
          .selectAll('line')
          .data(filteredEdges)
          .enter()
          .append('line')
          .attr('stroke', (d) => getEdgeColor(Number(d.collusionScore || 0)))
          .attr('stroke-opacity', 0.75)
          .attr('stroke-width', (d) => 1.5 + Math.max(0, Number(d.correlationStrength || 0)) * 5)
          .on('mousemove', (event, d) => {
            setTooltip({
              x: event.clientX + 16,
              y: event.clientY + 16,
              edge: d,
            })
          })
          .on('mouseleave', () => setTooltip(null))

        const groupHighlights = (graph.collusionGroups || []).filter((group) => (group.employeeIds || []).length >= 2)
        const groupSelection = groupLayer.selectAll('circle').data(groupHighlights).enter().append('circle')
          .attr('fill', 'rgba(239,68,68,0.08)')
          .attr('stroke', 'rgba(248,113,113,0.22)')
          .attr('stroke-width', 1.5)

        const nodeSelection = nodeLayer
          .selectAll('g')
          .data(nodes)
          .enter()
          .append('g')
          .style('cursor', 'pointer')

        nodeSelection
          .append('circle')
          .attr('r', (d) => 24 + Number(d.currentItsScore || 0) * 18)
          .attr('fill', (d) => getNodeColor(Number(d.currentItsScore || 0)))
          .attr('fill-opacity', 0.9)
          .attr('stroke', 'rgba(255,255,255,0.85)')
          .attr('stroke-width', 2)
          .attr('filter', 'url(#collusion-glow)')

        nodeSelection
          .append('text')
          .attr('text-anchor', 'middle')
          .attr('dy', '0.35em')
          .attr('fill', '#ffffff')
          .attr('font-size', 13)
          .attr('font-weight', 700)
          .text((d) => Number(d.currentItsScore || 0).toFixed(2))

        labelLayer
          .selectAll('text')
          .data(nodes)
          .enter()
          .append('text')
          .attr('text-anchor', 'middle')
          .attr('fill', 'rgba(255,255,255,0.82)')
          .attr('font-size', 12)
          .attr('font-weight', 500)
          .text((d) => d.employeeName || d.employeeId)

        simulation.on('tick', () => {
          edgeSelection
            .attr('x1', (d) => d.source.x)
            .attr('y1', (d) => d.source.y)
            .attr('x2', (d) => d.target.x)
            .attr('y2', (d) => d.target.y)

          nodeSelection.attr('transform', (d) => `translate(${d.x},${d.y})`)
          labelLayer.selectAll('text')
            .attr('x', (d) => d.x)
            .attr('y', (d) => d.y + 44)

          groupSelection.each(function (group) {
            const members = nodes.filter((node) => (group.employeeIds || []).includes(node.employeeId))
            if (!members.length) return
            const centerX = members.reduce((sum, node) => sum + node.x, 0) / members.length
            const centerY = members.reduce((sum, node) => sum + node.y, 0) / members.length
            const radius = Math.max(
              70,
              ...members.map((node) => Math.hypot(node.x - centerX, node.y - centerY) + 48),
            )
            d3.select(this)
              .attr('cx', centerX)
              .attr('cy', centerY)
              .attr('r', radius)
          })
        })
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to render graph')
        }
      }
    }

    void renderGraph()
    return () => {
      cancelled = true
    }
  }, [graph])

  const hasEdges = Boolean(graph?.edges?.length)

  return (
    <div className="rounded-[28px] border border-white/10 bg-[linear-gradient(145deg,rgba(16,24,39,0.98),rgba(28,25,45,0.92))] p-6 shadow-[0_24px_80px_rgba(6,8,18,0.45)]">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.32em] text-red-300/60">Collusion Detection</p>
          <h2 className="mt-2 text-2xl font-semibold text-white">Behavioral Correlation Graph</h2>
          <p className="mt-2 text-sm text-white/45">Real-time behavioral links between active employees across the last 5 minutes.</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-right">
          <p className="text-[11px] uppercase tracking-[0.24em] text-white/35">Last Updated</p>
          <p className="mt-1 text-sm font-medium text-white/75">{lastUpdated || 'Awaiting first snapshot'}</p>
        </div>
      </div>

      {loading ? <div className="flex h-[480px] items-center justify-center text-sm text-white/40">Loading graph snapshot…</div> : null}
      {!loading && error ? <div className="flex h-[160px] items-center justify-center rounded-2xl border border-red-500/20 bg-red-500/10 text-sm text-red-200">{error}</div> : null}
      {!loading && !error && !hasEdges ? (
        <div className="flex h-[320px] flex-col items-center justify-center rounded-3xl border border-white/10 bg-white/[0.02] text-center text-white/45">
          <p className="text-lg font-medium text-white/70">No correlated activity detected in the last 5 minutes</p>
          <p className="mt-2 text-sm">We’ll render the graph as soon as statistically meaningful edges appear.</p>
        </div>
      ) : null}
      <div ref={containerRef} className={hasEdges ? 'relative min-h-[480px]' : 'hidden'} />

      {tooltip?.edge ? (
        <div
          className="pointer-events-none fixed z-50 max-w-xs rounded-2xl border border-white/10 bg-slate-950/95 px-4 py-3 text-sm text-white shadow-2xl"
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          <p className="font-semibold text-white">{tooltip.edge.patternFlags?.[0] || tooltip.edge.correlationType}</p>
          <p className="mt-1 text-white/70">Collusion Score: {(Number(tooltip.edge.collusionScore || 0) * 100).toFixed(0)}%</p>
          <p className="text-white/70">Correlation Strength: {(Number(tooltip.edge.correlationStrength || 0) * 100).toFixed(0)}%</p>
          <p className="text-white/70">Time Offset: {Number(tooltip.edge.timeOffsetSeconds || 0)}s</p>
          <p className="mt-2 text-xs uppercase tracking-[0.18em] text-white/40">Evidence Fields</p>
          <p className="mt-1 text-white/70">{(tooltip.edge.evidenceFields || []).join(', ') || 'Pattern-level temporal alignment'}</p>
        </div>
      ) : null}
    </div>
  )
}

