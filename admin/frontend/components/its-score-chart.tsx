'use client'

import { useEffect, useMemo, useRef } from 'react'
import { ColorType, CrosshairMode, LineStyle, createChart } from 'lightweight-charts'

type ScorePoint = {
  timestamp: string
  itsScore: number
}

type CandlePoint = {
  time: number
  open: number
  high: number
  low: number
  close: number
  count: number
}

export function ITSScoreChart({ data = [], threshold = 0.7 }: { data?: ScorePoint[]; threshold?: number }) {
  const chartContainerRef = useRef<HTMLDivElement | null>(null)

  const candleData = useMemo<CandlePoint[]>(() => {
    if (!Array.isArray(data) || data.length === 0) return []

    const sorted = [...data]
      .filter((point) => typeof point?.itsScore === 'number' && point?.timestamp)
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())

    const buckets = new Map<number, CandlePoint>()
    sorted.forEach((point) => {
      const ts = new Date(point.timestamp)
      if (Number.isNaN(ts.getTime())) return
      const bucketTime = Math.floor(ts.getTime() / (5 * 60 * 1000)) * (5 * 60)
      const existing = buckets.get(bucketTime)

      if (!existing) {
        buckets.set(bucketTime, {
          time: bucketTime,
          open: point.itsScore,
          high: point.itsScore,
          low: point.itsScore,
          close: point.itsScore,
          count: 1,
        })
        return
      }

      existing.high = Math.max(existing.high, point.itsScore)
      existing.low = Math.min(existing.low, point.itsScore)
      existing.close = point.itsScore
      existing.count += 1
    })

    return Array.from(buckets.values()).sort((a, b) => a.time - b.time)
  }, [data])

  const volumeData = useMemo(
    () =>
      candleData.map((candle) => ({
        time: candle.time as any,
        value: candle.count,
        color: candle.close >= candle.open ? 'rgba(26, 158, 110, 0.4)' : 'rgba(239, 68, 68, 0.4)',
      })),
    [candleData]
  )

  useEffect(() => {
    if (!chartContainerRef.current) return

    const chart = createChart(chartContainerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: '#12121f' },
        textColor: '#888888',
        fontSize: 11,
        fontFamily: 'ui-sans-serif, system-ui, sans-serif',
      },
      grid: {
        vertLines: { color: 'rgba(255,255,255,0.04)' },
        horzLines: { color: 'rgba(255,255,255,0.04)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(26, 158, 110, 0.5)',
          labelBackgroundColor: '#1a9e6e',
        },
        horzLine: {
          color: 'rgba(26, 158, 110, 0.5)',
          labelBackgroundColor: '#1a9e6e',
        },
      },
      rightPriceScale: {
        borderColor: 'rgba(255,255,255,0.08)',
        scaleMargins: { top: 0.1, bottom: 0.3 },
      },
      timeScale: {
        borderColor: 'rgba(255,255,255,0.08)',
        timeVisible: true,
        secondsVisible: false,
        barSpacing: 12,
      },
      handleScroll: true,
      handleScale: true,
      width: chartContainerRef.current.clientWidth,
      height: 320,
    })

    const candleSeries = chart.addCandlestickSeries({
      upColor: '#1a9e6e',
      downColor: '#ef4444',
      borderUpColor: '#1a9e6e',
      borderDownColor: '#ef4444',
      wickUpColor: '#1a9e6e',
      wickDownColor: '#ef4444',
      priceFormat: { type: 'price', precision: 3, minMove: 0.001 },
    })

    const volumeSeries = chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
    })

    chart.priceScale('volume').applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    })

    candleSeries.createPriceLine({
      price: threshold,
      color: '#ef4444',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: `RISK ${threshold.toFixed(2)}`,
    })

    if (candleData.length > 0) {
      candleSeries.setData(candleData.map((candle) => ({ ...candle, time: candle.time as any })))
      volumeSeries.setData(volumeData)
      chart.timeScale().fitContent()
    } else {
      const now = Math.floor(Date.now() / 1000)
      candleSeries.setData(
        Array.from({ length: 20 }, (_, i) => ({
          time: (now - (19 - i) * 300) as any,
          open: 0.12 + Math.random() * 0.05,
          high: 0.18 + Math.random() * 0.05,
          low: 0.08 + Math.random() * 0.04,
          close: 0.13 + Math.random() * 0.04,
        }))
      )
      chart.timeScale().fitContent()
    }

    const resizeObserver = new ResizeObserver((entries) => {
      if (entries[0]) {
        chart.applyOptions({ width: entries[0].contentRect.width })
      }
    })
    resizeObserver.observe(chartContainerRef.current)

    return () => {
      resizeObserver.disconnect()
      chart.remove()
    }
  }, [candleData, threshold, volumeData])

  return (
    <div
      style={{
        background: '#12121f',
        borderRadius: 12,
        padding: '16px',
        border: '1px solid rgba(255,255,255,0.06)',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 12,
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h3 style={{ color: '#fff', fontSize: '1rem', fontWeight: 700, margin: 0 }}>ITS Score Trend</h3>
          <p style={{ color: '#888', fontSize: '0.75rem', margin: '2px 0 0' }}>
            5-minute candles • Scroll to zoom • Drag to pan
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span
            style={{
              background: 'rgba(26,158,110,0.15)',
              border: '1px solid #1a9e6e',
              color: '#1a9e6e',
              padding: '3px 10px',
              borderRadius: 20,
              fontSize: '0.75rem',
              fontWeight: 700,
            }}
          >
            ▲ IMPROVING
          </span>
          <span
            style={{
              background: 'rgba(239,68,68,0.15)',
              border: '1px solid #ef4444',
              color: '#ef4444',
              padding: '3px 10px',
              borderRadius: 20,
              fontSize: '0.75rem',
              fontWeight: 700,
            }}
          >
            ▼ WORSENING
          </span>
          <span
            style={{
              background: 'rgba(239,68,68,0.1)',
              border: '1px solid rgba(239,68,68,0.4)',
              color: '#ef4444',
              padding: '3px 10px',
              borderRadius: 20,
              fontSize: '0.75rem',
              fontWeight: 600,
            }}
          >
            THRESHOLD {threshold.toFixed(2)}
          </span>
        </div>
      </div>

      <div ref={chartContainerRef} style={{ width: '100%' }} />

      <div
        style={{
          display: 'flex',
          gap: 16,
          marginTop: 10,
          paddingTop: 10,
          borderTop: '1px solid rgba(255,255,255,0.06)',
          flexWrap: 'wrap',
        }}
      >
        {[
          { label: 'Open', color: '#888' },
          { label: 'High', color: '#1a9e6e' },
          { label: 'Low', color: '#ef4444' },
          { label: 'Close', color: '#fff' },
          { label: 'Volume = Activity Count', color: '#555' },
        ].map(({ label, color }) => (
          <span key={label} style={{ color, fontSize: '0.7rem' }}>
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}
