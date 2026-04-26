import { employeeApi, EmployeeApiError } from '@/lib/api'

export type TrackerAllowedKey =
  | 'typingSpeed'
  | 'mouseSpeed'
  | 'keystrokes'
  | 'clickCount'
  | 'scrollCount'
  | 'copyPasteActivity'
  | 'activeWindowTitle'
  | 'appsUsed'
  | 'avgDwellTimeMs'
  | 'avgFlightTimeMs'
  | 'typingRhythmScore'
  | 'focusScore'
  | 'activeMs'
  | 'idleMs'
  | 'blurCount'
  | 'focusCount'
  | 'clipboardCount'
  | 'clipboardMetadata'

export type TrackerLiveMetrics = {
  keystrokesCount: number
  mouseSpeedPxPerSec: number
  clickCount: number
  scrollCount: number
  activeMs: number
  idleMs: number
  typingWpmEstimate: number
  typingRhythmScore: number
  activeWindowTitle: string
  uniqueAppsUsed: number
  avgDwellTimeMs: number
  avgFlightTimeMs: number
  focusScore: number
  copyPasteActivity: number
  blurCount: number
  focusCount: number
  clipboardClassification: string
  clipboardEntropy: number
  clipboardLength: number
}

type KeystrokeTimingEvent = {
  key: string
  eventType: 'down'
  timestamp: number
}

type KeystrokeDNA = {
  meanDigraphLatency: number
  stdDigraphLatency: number
  medianDigraphLatency: number
  meanBurstLength: number
  burstCount: number
  pauseFrequency: number
  meanPauseDuration: number
  meanBackspaceInterval: number
}

type StartOptions = {
  enabled: boolean
  employeeId?: string
  sessionId?: string
  visibleKeys?: string[]
  onAuthFailure?: (code?: string) => void
  onBatchSubmitted?: () => void
}

const UI_TICK_MS = 1000
const BATCH_MS = 5000
const IDLE_THRESHOLD_MS = 12000
const MAX_RETRY_MS = 30000

const INITIAL_METRICS: TrackerLiveMetrics = {
  keystrokesCount: 0,
  mouseSpeedPxPerSec: 0,
  clickCount: 0,
  scrollCount: 0,
  activeMs: 0,
  idleMs: 0,
  typingWpmEstimate: 0,
  typingRhythmScore: 0,
  activeWindowTitle: typeof document !== 'undefined' ? document.title || 'Employee Portal' : 'Employee Portal',
  uniqueAppsUsed: 1,
  avgDwellTimeMs: 0,
  avgFlightTimeMs: 0,
  focusScore: 100,
  copyPasteActivity: 0,
  blurCount: 0,
  focusCount: 0,
  clipboardClassification: 'normal',
  clipboardEntropy: 0,
  clipboardLength: 0,
}

class EmployeeTracker {
  private running = false
  private sessionId = ''
  private allowedKeys = new Set<string>()
  private subscribers = new Set<(metrics: TrackerLiveMetrics) => void>()
  private onAuthFailure?: (code?: string) => void
  private onBatchSubmitted?: () => void

  private uiInterval: ReturnType<typeof setInterval> | null = null
  private batchInterval: ReturnType<typeof setInterval> | null = null
  private retryTimeout: ReturnType<typeof setTimeout> | null = null
  private batchInFlight = false
  private backoffMs = BATCH_MS

  private startedAt = Date.now()
  private intervalStart = Date.now()
  private lastInputAt = Date.now()
  private metrics: TrackerLiveMetrics = { ...INITIAL_METRICS }
  private appSet = new Set<string>([INITIAL_METRICS.activeWindowTitle])
  private rollingKeyTimes: number[] = []
  private keyTimesBatch: number[] = []
  private totals = {
    keys: 0,
    clicks: 0,
    scrolls: 0,
    mouseDistance: 0,
    copyPaste: 0,
    blurCount: 0,
    focusCount: 0,
  }
  private latestClipboardMetadata: {
    hash: string
    length: number
    entropy: number
    classification: string
    redacted_preview: string
    eventType: 'copy' | 'cut' | 'paste'
  } | null = null
  private batch = {
    keyCount: 0,
    clickCount: 0,
    scrollCount: 0,
    mouseDistance: 0,
    copyPaste: 0,
    lastX: 0,
    lastY: 0,
    mouseInit: false,
  }

  private keystrokeTimingBatch: KeystrokeTimingEvent[] = []

  private keydownHandler = (event: KeyboardEvent) => this.onKeyDown(event)
  private clickHandler = () => this.onClick()
  private scrollHandler = () => this.onScroll()
  private mousemoveHandler = (event: MouseEvent) => this.onMouseMove(event)
  private copyHandler = () => this.onClipboardEvent('copy')
  private cutHandler = () => this.onClipboardEvent('cut')
  private pasteHandler = (event: ClipboardEvent) => this.onClipboardEvent('paste', event)
  private visibilityHandler = () => this.onVisibilityChange()
  private focusHandler = () => this.onFocus()
  private blurHandler = () => this.onBlur()
  start(options: StartOptions) {
    if (!options.enabled || !options.sessionId) {
      this.stop()
      return
    }

    if (this.running && this.sessionId === options.sessionId) {
      this.allowedKeys = new Set(options.visibleKeys || [])
      this.onAuthFailure = options.onAuthFailure
      this.onBatchSubmitted = options.onBatchSubmitted
      return
    }

    this.stop()
    this.running = true
    this.sessionId = options.sessionId
    this.allowedKeys = new Set(options.visibleKeys || [])
    this.onAuthFailure = options.onAuthFailure
    this.onBatchSubmitted = options.onBatchSubmitted
    this.startedAt = Date.now()
    this.intervalStart = Date.now()
    this.lastInputAt = Date.now()
    this.metrics = { ...INITIAL_METRICS, activeWindowTitle: this.getAppKey() }
    this.appSet = new Set([this.metrics.activeWindowTitle])
    this.rollingKeyTimes = []
    this.keyTimesBatch = []
    this.keystrokeTimingBatch = []
    this.keystrokeTimingBatch = []
    this.totals = {
      keys: 0,
      clicks: 0,
      scrolls: 0,
      mouseDistance: 0,
      copyPaste: 0,
      blurCount: 0,
      focusCount: 0,
    }
    this.latestClipboardMetadata = null
    this.batch = {
      keyCount: 0,
      clickCount: 0,
      scrollCount: 0,
      mouseDistance: 0,
      copyPaste: 0,
      lastX: 0,
      lastY: 0,
      mouseInit: false,
    }
    this.backoffMs = BATCH_MS

    window.addEventListener('keydown', this.keydownHandler)
    window.addEventListener('click', this.clickHandler)
    window.addEventListener('scroll', this.scrollHandler, { passive: true })
    window.addEventListener('mousemove', this.mousemoveHandler)
    window.addEventListener('copy', this.copyHandler)
    window.addEventListener('cut', this.cutHandler)
    window.addEventListener('paste', this.pasteHandler)
    document.addEventListener('visibilitychange', this.visibilityHandler)
    window.addEventListener('focus', this.focusHandler)
    window.addEventListener('blur', this.blurHandler)
    this.uiInterval = setInterval(() => this.tickUi(), UI_TICK_MS)
    this.batchInterval = setInterval(() => {
      void this.flush()
    }, BATCH_MS)
    this.emit()
  }

  subscribe(listener: (metrics: TrackerLiveMetrics) => void) {
    this.subscribers.add(listener)
    listener(this.metrics)
    return () => this.subscribers.delete(listener)
  }

  stop() {
    if (!this.running) return
    this.running = false
    window.removeEventListener('keydown', this.keydownHandler)
    window.removeEventListener('click', this.clickHandler)
    window.removeEventListener('scroll', this.scrollHandler)
    window.removeEventListener('mousemove', this.mousemoveHandler)
    window.removeEventListener('copy', this.copyHandler)
    window.removeEventListener('cut', this.cutHandler)
    window.removeEventListener('paste', this.pasteHandler)
    document.removeEventListener('visibilitychange', this.visibilityHandler)
    window.removeEventListener('focus', this.focusHandler)
    window.removeEventListener('blur', this.blurHandler)
    if (this.uiInterval) clearInterval(this.uiInterval)
    if (this.batchInterval) clearInterval(this.batchInterval)
    if (this.retryTimeout) clearTimeout(this.retryTimeout)
    this.uiInterval = null
    this.batchInterval = null
    this.retryTimeout = null
    this.batchInFlight = false
    this.sessionId = ''
  }

  async flush() {
    if (!this.running || !this.sessionId || this.batchInFlight) return
    this.batchInFlight = true
    const now = Date.now()
    const elapsedMs = Math.max(1, now - this.intervalStart)
    const elapsedMin = elapsedMs / 60000
    const elapsedSec = elapsedMs / 1000
    const rawWpm = this.batch.keyCount / 5 / Math.max(elapsedMin, 1 / 60)
    const rawMouseSpeed = this.batch.mouseDistance / Math.max(elapsedSec, 1)
    const appName = this.getAppKey()
    this.appSet.add(appName)
    const avgFlightTimeMs = this.computeFlightTime(this.keyTimesBatch)
    const avgDwellTimeMs = Number(Math.min(240, Math.max(30, 120 - rawWpm)).toFixed(0))
    const typingRhythmScore = Number(
      avgFlightTimeMs > 0 ? Math.max(0, Math.min(100, 100 - avgFlightTimeMs / 8)).toFixed(1) : 0
    )
    const focusScore = this.computeFocus(rawWpm, rawMouseSpeed, this.batch.scrollCount)
    const idleMs = Math.max(0, now - this.lastInputAt - IDLE_THRESHOLD_MS)

    const keystrokeDNA = this.computeKeystrokeDNA()
    const valueByKey: Record<string, unknown> = {
      typingSpeed: Number.isFinite(rawWpm) ? Number(rawWpm.toFixed(2)) : 0,
      mouseSpeed: Number.isFinite(rawMouseSpeed) ? Number(rawMouseSpeed.toFixed(2)) : 0,
      keystrokes: this.batch.keyCount,
      clickCount: this.batch.clickCount,
      scrollCount: this.batch.scrollCount,
      copyPasteActivity: this.batch.copyPaste,
      clipboardCount: this.batch.copyPaste,
      activeWindowTitle: appName,
      appsUsed: this.appSet.size || 1,
      avgDwellTimeMs,
      avgFlightTimeMs: Number(avgFlightTimeMs.toFixed(0)),
      typingRhythmScore,
      focusScore,
      activeMs: now - this.startedAt,
      idleMs,
      blurCount: this.totals.blurCount,
      focusCount: this.totals.focusCount,
      clipboardMetadata: this.latestClipboardMetadata,
    }

    const allowed = this.allowedKeys
    const behavior: Record<string, unknown> = {}
    Object.entries(valueByKey).forEach(([key, value]) => {
      if (allowed.has(key)) {
        behavior[key] = value
      }
    })

    try {
      await employeeApi.submitTracking({
        sessionId: this.sessionId,
        behavior,
        keystrokeDynamics: {
          typingSpeed: Number(valueByKey.typingSpeed ?? 0),
        },
        mouseMovement: {
          speed: Number(valueByKey.mouseSpeed ?? 0),
        },
        sessionData: {
          duration: Number(((now - this.startedAt) / 60000).toFixed(2)),
          activeTime: Number(elapsedMin.toFixed(2)),
          idleTime: Number((idleMs / 60000).toFixed(2)),
        },
        systemUsage: {
          copyPasteActivity: Number(valueByKey.copyPasteActivity ?? 0),
          applicationPatterns: [{ name: appName, timeSpent: Number(elapsedMin.toFixed(2)), category: 'Browser' }],
          clipboard: this.latestClipboardMetadata
            ? {
                hash: this.latestClipboardMetadata.hash,
                length: this.latestClipboardMetadata.length,
                entropy: this.latestClipboardMetadata.entropy,
                classification: this.latestClipboardMetadata.classification,
                redacted_preview: this.latestClipboardMetadata.redacted_preview,
                eventType: this.latestClipboardMetadata.eventType,
              }
            : undefined,
        },
        keystrokeDNA,
        visualMonitoring: {
          activeWindow: appName,
        },
      })
      this.onBatchSubmitted?.()
      this.backoffMs = BATCH_MS
      this.resetBatch(now)
    } catch (error) {
      if (error instanceof EmployeeApiError && (error.status === 401 || error.status === 403)) {
        this.stop()
        this.onAuthFailure?.(error.code)
      } else {
        this.scheduleRetry()
      }
    } finally {
      this.batchInFlight = false
    }
  }

  private scheduleRetry() {
    if (this.retryTimeout) return
    const waitMs = Math.min(MAX_RETRY_MS, this.backoffMs)
    this.retryTimeout = setTimeout(() => {
      this.retryTimeout = null
      this.backoffMs = Math.min(MAX_RETRY_MS, this.backoffMs * 2)
      void this.flush()
    }, waitMs)
  }

  private onKeyDown(event: KeyboardEvent) {
    if (!this.shouldCapture(['typingSpeed', 'keystrokes', 'avgFlightTimeMs', 'typingRhythmScore', 'focusScore'])) {
      return
    }
    const now = Date.now()
    this.lastInputAt = now
    this.batch.keyCount += 1
    this.keystrokeTimingBatch.push({
      key: this.anonymizeKey(event.key),
      eventType: 'down',
      timestamp: now / 1000,
    })
    if (this.keystrokeTimingBatch.length > 500) {
      this.keystrokeTimingBatch = this.keystrokeTimingBatch.slice(-500)
    }
    this.totals.keys += 1
    this.rollingKeyTimes.push(now)
    this.keyTimesBatch.push(now)
    if (this.rollingKeyTimes.length > 2048) this.rollingKeyTimes = this.rollingKeyTimes.slice(-2048)
    if (this.keyTimesBatch.length > 1024) this.keyTimesBatch = this.keyTimesBatch.slice(-1024)
  }

  private onClick() {
    if (!this.shouldCapture(['clickCount', 'focusScore'])) {
      return
    }
    this.lastInputAt = Date.now()
    this.batch.clickCount += 1
    this.totals.clicks += 1
  }

  private onScroll() {
    if (!this.shouldCapture(['scrollCount', 'focusScore'])) {
      return
    }
    this.lastInputAt = Date.now()
    this.batch.scrollCount += 1
    this.totals.scrolls += 1
  }

  private onMouseMove(event: MouseEvent) {
    if (!this.shouldCapture(['mouseSpeed', 'focusScore'])) {
      return
    }
    this.lastInputAt = Date.now()
    if (!this.batch.mouseInit) {
      this.batch.lastX = event.clientX
      this.batch.lastY = event.clientY
      this.batch.mouseInit = true
      return
    }
    const dx = event.clientX - this.batch.lastX
    const dy = event.clientY - this.batch.lastY
    const dist = Math.sqrt(dx * dx + dy * dy)
    this.batch.mouseDistance += dist
    this.totals.mouseDistance += dist
    this.batch.lastX = event.clientX
    this.batch.lastY = event.clientY
  }

  private onClipboardEvent(eventType: 'copy' | 'cut' | 'paste', event?: ClipboardEvent) {
    if (!this.shouldCapture(['copyPasteActivity', 'clipboardCount', 'clipboardMetadata'])) {
      return
    }
    this.lastInputAt = Date.now()
    this.batch.copyPaste += 1
    this.totals.copyPaste += 1
    if (eventType !== 'paste') return
    const pastedText = event?.clipboardData?.getData('text') || ''
    const text = String(pastedText || '')
    if (!text) return
    void this.updateClipboardMetadata(text, eventType)
  }

  private onVisibilityChange() {
    if (!this.shouldCapture(['activeWindowTitle', 'appsUsed'])) {
      return
    }
    const appName = this.getAppKey()
    this.appSet.add(appName)
    this.metrics.activeWindowTitle = appName
    this.metrics.uniqueAppsUsed = this.appSet.size
    this.emit()
  }

  private onFocus() {
    if (!this.shouldCapture(['focusCount', 'activeMs', 'idleMs'])) {
      return
    }
    this.lastInputAt = Date.now()
    this.totals.focusCount += 1
  }

  private onBlur() {
    if (!this.shouldCapture(['blurCount', 'activeMs', 'idleMs'])) {
      return
    }
    this.totals.blurCount += 1
  }

  private tickUi() {
    if (!this.running) return
    const now = Date.now()
    const elapsedMs = Math.max(1, now - this.intervalStart)
    const elapsedSec = elapsedMs / 1000
    this.rollingKeyTimes = this.rollingKeyTimes.filter((value) => value >= now - 60000)
    const wpm = this.rollingKeyTimes.length / 5
    const mouseSpeed = this.batch.mouseDistance / Math.max(elapsedSec, 1)
    const avgFlightTime = this.computeFlightTime(this.keyTimesBatch)
    const dwell = Number(Math.min(240, Math.max(30, 120 - wpm)).toFixed(0))
    const rhythm = Number(
      avgFlightTime > 0 ? Math.max(0, Math.min(100, 100 - avgFlightTime / 8)).toFixed(1) : 0
    )
    const focus = this.computeFocus(wpm, mouseSpeed, this.batch.scrollCount)
    const activeTitle = this.getAppKey()
    this.appSet.add(activeTitle)
    const idleMs = Math.max(0, now - this.lastInputAt - IDLE_THRESHOLD_MS)

    this.metrics = {
      ...this.metrics,
      keystrokesCount: this.totals.keys,
      mouseSpeedPxPerSec: Number(mouseSpeed.toFixed(1)),
      clickCount: this.totals.clicks,
      scrollCount: this.totals.scrolls,
      activeMs: now - this.startedAt,
      idleMs,
      typingWpmEstimate: Number(wpm.toFixed(1)),
      typingRhythmScore: rhythm,
      activeWindowTitle: activeTitle,
      uniqueAppsUsed: this.appSet.size || 1,
      avgDwellTimeMs: dwell,
      avgFlightTimeMs: Number(avgFlightTime.toFixed(0)),
      focusScore: focus,
      copyPasteActivity: this.totals.copyPaste,
      blurCount: this.totals.blurCount,
      focusCount: this.totals.focusCount,
      clipboardClassification: this.latestClipboardMetadata?.classification || 'normal',
      clipboardEntropy: this.latestClipboardMetadata?.entropy || 0,
      clipboardLength: this.latestClipboardMetadata?.length || 0,
    }
    this.emit()
  }

  private computeFlightTime(timestamps: number[]) {
    if (timestamps.length < 2) return 0
    let total = 0
    for (let idx = 1; idx < timestamps.length; idx += 1) {
      total += timestamps[idx] - timestamps[idx - 1]
    }
    return total / (timestamps.length - 1)
  }

  private anonymizeKey(key: string) {
    const value = String(key || '').toLowerCase()
    if (value === 'backspace') return 'backspace'
    if (value === 'enter') return 'enter'
    if (value === 'tab') return 'tab'
    if (value === ' ') return 'space'
    if (value.length === 1 && /[a-z]/.test(value)) return 'alpha'
    if (value.length === 1 && /[0-9]/.test(value)) return 'digit'
    return 'special'
  }

  private computeKeystrokeDNA(): KeystrokeDNA {
    const timings = this.keystrokeTimingBatch
    const digraphLatencies: number[] = []
    for (let index = 1; index < timings.length; index += 1) {
      if (timings[index].eventType !== 'down') continue
      const latency = timings[index].timestamp - timings[index - 1].timestamp
      if (latency > 0.02 && latency < 2.0) {
        digraphLatencies.push(latency)
      }
    }

    const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0)
    const std = (values: number[]) => {
      if (!values.length) return 0
      const avg = mean(values)
      const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / values.length
      return Math.sqrt(variance)
    }
    const median = (values: number[]) => {
      if (!values.length) return 0
      const sorted = [...values].sort((a, b) => a - b)
      const mid = Math.floor(sorted.length / 2)
      return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
    }

    const burstLengths: number[] = []
    let currentBurst = 1
    digraphLatencies.forEach((latency) => {
      if (latency < 0.15) {
        currentBurst += 1
      } else {
        burstLengths.push(currentBurst)
        currentBurst = 1
      }
    })
    if (digraphLatencies.length) burstLengths.push(currentBurst)

    const pauses = digraphLatencies.filter((latency) => latency > 0.5)
    const backspacePositions = timings
      .map((item, index) => (item.key === 'backspace' ? index : -1))
      .filter((index) => index >= 0)
    const backspaceIntervals: number[] = []
    for (let index = 1; index < backspacePositions.length; index += 1) {
      backspaceIntervals.push(backspacePositions[index] - backspacePositions[index - 1])
    }

    return {
      meanDigraphLatency: Number(mean(digraphLatencies).toFixed(4)),
      stdDigraphLatency: Number(std(digraphLatencies).toFixed(4)),
      medianDigraphLatency: Number(median(digraphLatencies).toFixed(4)),
      meanBurstLength: Number(mean(burstLengths).toFixed(4)),
      burstCount: burstLengths.length,
      pauseFrequency: Number((pauses.length / Math.max(1, digraphLatencies.length)).toFixed(4)),
      meanPauseDuration: Number(mean(pauses).toFixed(4)),
      meanBackspaceInterval: Number(mean(backspaceIntervals).toFixed(4)),
    }
  }

  private computeFocus(wpm: number, mouseSpeed: number, scrollCount: number) {
    const focusFromInput = Math.min(55, (wpm / 80) * 55)
    const focusFromMouse = Math.min(25, (mouseSpeed / 800) * 25)
    const focusPenalty = Math.min(20, scrollCount * 0.2)
    return Number(Math.max(0, Math.min(100, focusFromInput + focusFromMouse + 25 - focusPenalty)).toFixed(0))
  }

  private toSizeBucket(totalBytes: number) {
    const mb = totalBytes / (1024 * 1024)
    if (mb <= 0) return 'none'
    if (mb < 1) return '<1MB'
    if (mb < 10) return '1-10MB'
    if (mb < 100) return '10-100MB'
    return '100MB+'
  }

  private getAppKey() {
    const title = document.title || 'Employee Portal'
    const route = window.location.pathname || ''
    return `${title}${route ? ` (${route})` : ''}`
  }

  private shouldCapture(keys: string[]) {
    if (!this.allowedKeys.size) return false
    return keys.some((key) => this.allowedKeys.has(key))
  }

  private redactPreview(text: string) {
    const preview = text.slice(0, 20)
    return preview.replace(/[A-Za-z0-9]/g, '*')
  }

  private hashTextFallback(text: string) {
    let hash = 0
    for (let index = 0; index < text.length; index += 1) {
      hash = (hash << 5) - hash + text.charCodeAt(index)
      hash |= 0
    }
    return `h_${Math.abs(hash)}`
  }

  private async updateClipboardMetadata(text: string, eventType: 'copy' | 'cut' | 'paste') {
    const hash = await this.sha256(text)
    const metadata = {
      hash,
      length: text.length,
      entropy: Number(this.calculateEntropy(text).toFixed(3)),
      classification: this.classifyClipboard(text),
      redacted_preview: this.redactPreview(text),
      eventType,
    }
    this.latestClipboardMetadata = metadata
    this.metrics.clipboardClassification = metadata.classification
    this.metrics.clipboardEntropy = metadata.entropy
    this.metrics.clipboardLength = metadata.length
    this.emit()
  }

  private async sha256(text: string) {
    if (typeof window !== 'undefined' && window.crypto?.subtle) {
      const encoded = new TextEncoder().encode(text)
      const digest = await window.crypto.subtle.digest('SHA-256', encoded)
      return Array.from(new Uint8Array(digest))
        .map((byte) => byte.toString(16).padStart(2, '0'))
        .join('')
    }
    return this.hashTextFallback(text)
  }

  private calculateEntropy(text: string) {
    if (!text.length) return 0
    const freq = new Map<string, number>()
    for (const ch of text) {
      freq.set(ch, (freq.get(ch) || 0) + 1)
    }
    let entropy = 0
    freq.forEach((count) => {
      const p = count / text.length
      entropy -= p * Math.log2(p)
    })
    return entropy
  }

  private classifyClipboard(text: string) {
    const value = text || ''
    const piiRegex = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i
    const credentialRegex = /\b(password|passwd|pwd|secret|token|api[_-]?key)\b/i
    const codeRegex = /(function\s+\w+|class\s+\w+|const\s+\w+\s*=|import\s+.+from)/i
    if (credentialRegex.test(value)) return 'credential'
    if (piiRegex.test(value)) return 'pii'
    if (codeRegex.test(value)) return 'code'
    return 'normal'
  }

  private resetBatch(now: number) {
    this.intervalStart = now
    this.batch.keyCount = 0
    this.batch.clickCount = 0
    this.batch.scrollCount = 0
    this.batch.mouseDistance = 0
    this.batch.copyPaste = 0
    this.keyTimesBatch = []
    this.keystrokeTimingBatch = []
  }

  private emit() {
    this.subscribers.forEach((listener) => listener(this.metrics))
  }
}

export const employeeTracker = new EmployeeTracker()
