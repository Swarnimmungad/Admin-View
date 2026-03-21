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

export function ITSScoreChart({
  data = [],
  threshold = 0.7,
}: {
  data?: ScorePoint[]
  threshold?: number
}) {
  const chartContainerRef = useRef<HTMLDivElement | null>(null)

  const candleData = useMemo<CandlePoint[]>(() => {
    if (!Array.isArray(data) || data.length === 0) return []

    const sorted = [...data]
      .filter((point) => typeof point?.itsScore === 'number' && point?.timestamp)
      .sort(
        (a, b) =>
          new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      )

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
        color:
          candle.close >= candle.open
            ? 'rgba(79, 142, 247, 0.35)'
            : 'rgba(239, 68, 68, 0.35)',
      })),
    [candleData]
  )

  useEffect(() => {
    if (!chartContainerRef.current) return

    const chart = createChart(chartContainerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#a0a0b8',
        fontSize: 11,
        fontFamily: 'Inter, system-ui, sans-serif',
      },
      grid: {
        vertLines: { color: 'rgba(255,255,255,0.05)' },
        horzLines: { color: 'rgba(255,255,255,0.05)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(79, 142, 247, 0.45)',
          labelBackgroundColor: '#4f8ef7',
        },
        horzLine: {
          color: 'rgba(79, 142, 247, 0.45)',
          labelBackgroundColor: '#4f8ef7',
        },
      },
      rightPriceScale: {
        borderColor: 'rgba(255,255,255,0.1)',
        scaleMargins: { top: 0.1, bottom: 0.3 },
      },
      timeScale: {
        borderColor: 'rgba(255,255,255,0.1)',
        timeVisible: true,
        secondsVisible: false,
        barSpacing: 12,
      },
      handleScroll: true,
      handleScale: true,
      width: chartContainerRef.current.clientWidth,
      height: 280,
    })

    const candleSeries = chart.addCandlestickSeries({
      upColor: '#4f8ef7',
      downColor: '#ef4444',
      borderUpColor: '#4f8ef7',
      borderDownColor: '#ef4444',
      wickUpColor: '#4f8ef7',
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
      title: 'Breach threshold',
    })

    if (candleData.length > 0) {
      candleSeries.setData(
        candleData.map((candle) => ({ ...candle, time: candle.time as any }))
      )
      volumeSeries.setData(volumeData)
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
    <div className="rounded-xl border border-white/8 bg-[#1a1a26] p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="m-0 text-base font-semibold text-white">ITS Score Trend</h3>
          <p className="mt-1 text-xs text-[#a0a0b8]">
            Five-minute candles with a live breach threshold overlay
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-blue-500/30 bg-blue-500/15 px-3 py-1 text-[11px] font-semibold text-blue-300">
            Trend line
          </span>
          <span className="rounded-full border border-red-500/30 bg-red-500/15 px-3 py-1 text-[11px] font-semibold text-red-300">
            Breach {threshold.toFixed(2)}
          </span>
        </div>
      </div>

      <div ref={chartContainerRef} style={{ width: '100%' }} />
    </div>
  )
}
