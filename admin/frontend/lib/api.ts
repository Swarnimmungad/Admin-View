export const ADMIN_API_BASE =
  import.meta.env.VITE_ADMIN_API_URL ||
  (typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_ADMIN_API_URL : undefined) ||
  "http://localhost:5001/api";

let authRedirectInProgress = false

export class AdminApiError extends Error {
  status: number
  code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

type AdminRequestOptions = RequestInit & {
  skipAuthRedirect?: boolean
}

const handleUnauthorized = () => {
  if (typeof window === 'undefined') return
  if (authRedirectInProgress) return
  authRedirectInProgress = true
  localStorage.removeItem('adminToken')
  localStorage.removeItem('adminUser')
  window.location.replace('/admin/login?from=main')
}

async function adminRequest<T>(path: string, options: AdminRequestOptions = {}): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('adminToken') : null
  const { skipAuthRedirect = false, ...requestOptions } = options

  const response = await fetch(`${ADMIN_API_BASE}${path}`, {
    ...requestOptions,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(requestOptions.headers || {}),
    },
    cache: 'no-store',
  })

  const payload = await response.json().catch(() => ({}))

  if (!response.ok) {
    const error = new AdminApiError(
      payload?.message || `Request failed (${response.status})`,
      response.status,
      payload?.code
    )

    if (!skipAuthRedirect && response.status === 401) {
      handleUnauthorized()
    }

    throw error
  }

  return payload as T
}

export const adminApi = {
  register(payload: {
    username: string
    email: string
    password: string
    role?: string
    managedDepartments?: string[]
  }) {
    return adminRequest<{
      success: boolean
      message: string
      admin: {
        username: string
        email: string
        role: string
        managedDepartments?: string[]
      }
    }>(
      '/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(payload),
        skipAuthRedirect: true,
      }
    )
  },

  login(email: string, password: string) {
    return adminRequest<{
      success: boolean
      token: string
      admin: {
        username: string
        email: string
        role: string
        permissions: string[]
        managedDepartments?: string[]
      }
    }>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
        skipAuthRedirect: true,
      }
    )
  },

  verify() {
    return adminRequest<{ success: boolean; admin: { username: string; email: string; role: string } }>('/auth/verify')
  },

  adminProfile() {
    return adminRequest<{ success: boolean; admin: any }>('/auth/profile')
  },

  updateAdminProfile(payload: Record<string, unknown>) {
    return adminRequest<{ success: boolean; admin: any; message: string }>('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
  },

  changeAdminPassword(payload: { currentPassword: string; newPassword: string }) {
    return adminRequest<{ success: boolean; message: string }>('/auth/change-password', {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
  },

  systemStats() {
    return adminRequest<{ success: boolean; stats: any }>('/auth/system-stats')
  },

  dashboard() {
    return adminRequest<{ success: boolean; data: any }>('/monitoring/dashboard')
  },

  systemHealth() {
    return adminRequest<{
      success: boolean
      services: {
        ml?: { online?: boolean }
        employeeBackend?: { online?: boolean }
        adminBackend?: { online?: boolean }
        inngest?: { online?: boolean }
      }
    }>('/system/health')
  },

  guardModeStatus() {
    return adminRequest<{ success: boolean; config: any; recentEvents: any[] }>('/guard-mode/status')
  },

  saveGuardModeConfig(payload: {
    officeHoursStart: string
    officeHoursEnd: string
    officeWorkDays: number[]
    managerEmail: string
    sustainedBreachDurationMs: number
  }) {
    return adminRequest<{ success: boolean; config: any }>('/guard-mode/config', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  toggleGuardMode(activate: boolean) {
    return adminRequest<{ success: boolean; config: any }>('/guard-mode/manual-toggle', {
      method: 'POST',
      body: JSON.stringify({ activate }),
    })
  },

  collusionGraphLatest() {
    return adminRequest<{ success: boolean; snapshot: any | null }>('/collusion/graph/latest')
  },

  collusionAlerts() {
    return adminRequest<{ success: boolean; alerts: any[] }>('/collusion/alerts')
  },

  resolveCollusionAlert(alertId: string) {
    return adminRequest<{ success: boolean; alert: any }>(`/collusion/alerts/${encodeURIComponent(alertId)}/resolve`, {
      method: 'POST',
    })
  },

  chartData(timeRange = 'daily', limit = 30) {
    return adminRequest<{ success: boolean; data: Array<{ time: string; threatScore: number; alerts: number; sessions?: number }> }>(
      `/analytics/chart-data?timeRange=${encodeURIComponent(timeRange)}&limit=${limit}`
    )
  },

  departments() {
    return adminRequest<{ success: boolean; departments: Array<{ name: string; employees: number; avgThreatScore: number; activeAlerts: number; riskLevel: string }> }>(
      '/analytics/department-risk'
    )
  },

  cases(
    params: {
      status?: string
      severity?: string
      userId?: string
      orgId?: string
      page?: number
      limit?: number
    } = {}
  ) {
    const query = new URLSearchParams()
    if (params.status) query.set('status', params.status)
    if (params.severity) query.set('severity', params.severity)
    if (params.userId) query.set('userId', params.userId)
    if (params.orgId) query.set('orgId', params.orgId)
    if (params.page) query.set('page', String(params.page))
    if (params.limit) query.set('limit', String(params.limit))

    return adminRequest<{ success: boolean; items: Array<any>; total: number }>(
      `/cases${query.toString() ? `?${query.toString()}` : ''}`
    )
  },

  caseDetail(caseId: string) {
    return adminRequest<{ success: boolean; case: any; events: any[]; evidence: any[] }>(`/cases/${caseId}`)
  },

  caseAction(caseId: string, payload: { action: string; reason?: string; outcome?: string }) {
    return adminRequest<{ success: boolean; case: any }>(`/cases/${caseId}/actions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  audit(
    params: {
      action?: string
      type?: string
      actorId?: string
      resourceType?: string
      page?: number
      limit?: number
    } = {}
  ) {
    const query = new URLSearchParams()
    if (params.action) query.set('action', params.action)
    if (params.type) query.set('type', params.type)
    if (params.actorId) query.set('actorId', params.actorId)
    if (params.resourceType) query.set('resourceType', params.resourceType)
    if (params.page) query.set('page', String(params.page))
    if (params.limit) query.set('limit', String(params.limit))
    return adminRequest<{ success: boolean; items: Array<any>; total?: number }>(
      `/audit${query.toString() ? `?${query.toString()}` : ''}`
    )
  },



  workspacesMine() {
    return adminRequest<{ success: boolean; workspaces: Array<any> }>('/workspaces/mine')
  },

  aiDecisions(limit = 20) {
    return adminRequest<{ success: boolean; decisions: Array<any> }>(
      `/workspace-access/ai-decisions?limit=${encodeURIComponent(String(limit))}`
    )
  },

  aiAssistantChat(payload: { message: string; context?: string; contextEmployeeId?: string }) {
    return adminRequest<{ success?: boolean; reply?: string; message?: string; content?: string; rateLimited?: boolean; cooldownActive?: boolean }>(
      '/ai-assistant/chat',
      {
        method: 'POST',
        body: JSON.stringify({
          message: payload.message,
          context: payload.context,
          contextEmployeeId: payload.contextEmployeeId,
          messages: [{ role: 'user', content: payload.message }],
        }),
      }
    )
  },

  getConfig() {
    return adminRequest<{ success: boolean; config: any }>('/config')
  },

  updateConfig(config: any, scope = 'global', scopeId = 'global') {
    return adminRequest<{ success: boolean; config: any }>('/config', {
      method: 'PUT',
      body: JSON.stringify({ scope, scopeId, config }),
    })
  },

  requestEvidenceAccess(artifactId: string, payload: { reasonCode?: string; reasonText?: string }) {
    return adminRequest<{
      success: boolean
      artifact: { artifactId: string; mimeType: string; redacted: boolean; ocr?: { keywords?: Array<{ word: string; count: number }> } }
      data: string
    }>(`/evidence/${encodeURIComponent(artifactId)}/request-access`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  employees(params: { limit?: number; search?: string; department?: string; status?: string } = {}) {
    const query = new URLSearchParams()
    if (params.limit) query.set('limit', String(params.limit))
    if (params.search) query.set('search', params.search)
    if (params.department) query.set('department', params.department)
    if (params.status) query.set('status', params.status)

    return adminRequest<{ success: boolean; employees: Array<any>; total: number }>(
      `/employees${query.toString() ? `?${query.toString()}` : ''}`
    )
  },


  forecastDashboard() {
    return adminRequest<{ success: boolean; forecasts: any[]; generatedAt?: string }>('/forecast/dashboard')
  },

  forecastEmployee(employeeId: string) {
    return adminRequest<{ success: boolean; forecast: any }>(`/forecast/employee/${encodeURIComponent(employeeId)}`)
  },

  warRoomSnapshot() {
    return adminRequest<{ success: boolean; snapshot: any; employees: any[]; orgThreat: any; countermeasures: any; eventStream: any[]; forecast: any; systemHealth: any }>('/war-room/snapshot')
  },

  warRoomThreatLevel() {
    return adminRequest<{ success: boolean; organisationThreatLevel: string; averageItsScore: number; criticalCount: number; highCount: number; elevatedCount: number; normalCount: number; timestamp: string }>('/war-room/org-threat-level')
  },

  generateForensicReport(payload: {
    employeeId: string
    sessionId: string
    options?: any
  }) {
    const token = typeof window !== 'undefined' ? localStorage.getItem('adminToken') : null
    return fetch(`${ADMIN_API_BASE}/reports/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    })
  },

  reportsList() {
    return adminRequest<{ success: boolean; reports: any[] }>('/reports/list')
  },

  nlQuery(question: string) {
    return adminRequest<{ success: boolean; question: string; answer: string; rawResults: any[]; queryExplanation: string; resultCount: number; executedAt: string }>('/nl-query', {
      method: 'POST',
      body: JSON.stringify({ question }),
    })
  },

  nlQuerySuggestions() {
    return adminRequest<{ success: boolean; suggestions: string[] }>('/nl-query/suggestions')
  },

  employeeDetail(employeeId: string) {
    return adminRequest<{ success: boolean; employee: any }>(
      `/employees/${encodeURIComponent(employeeId)}`
    )
  },

  employeeTrackingData(
    employeeId: string,
    params: { limit?: number; page?: number; sessionId?: string; timeRange?: string } = {}
  ) {
    const query = new URLSearchParams()
    if (params.limit) query.set('limit', String(params.limit))
    if (params.page) query.set('page', String(params.page))
    if (params.sessionId) query.set('sessionId', params.sessionId)
    if (params.timeRange) query.set('timeRange', params.timeRange)
    return adminRequest<{ success: boolean; data: Array<any>; analytics?: any; pagination?: any }>(
      `/employees/${encodeURIComponent(employeeId)}/tracking-data${
        query.toString() ? `?${query.toString()}` : ''
      }`
    )
  },

  employeeSessions(employeeId: string, params: { limit?: number; timeRange?: string; status?: string } = {}) {
    const query = new URLSearchParams()
    if (params.limit) query.set('limit', String(params.limit))
    if (params.timeRange) query.set('timeRange', params.timeRange)
    if (params.status) query.set('status', params.status)
    return adminRequest<{ success: boolean; sessions: Array<any>; total: number }>(
      `/employees/${encodeURIComponent(employeeId)}/sessions${
        query.toString() ? `?${query.toString()}` : ''
      }`
    )
  },

  employeeAlerts(employeeId: string, params: { limit?: number; status?: string; severity?: string } = {}) {
    const query = new URLSearchParams()
    if (params.limit) query.set('limit', String(params.limit))
    if (params.status) query.set('status', params.status)
    if (params.severity) query.set('severity', params.severity)
    return adminRequest<{ success: boolean; alerts: Array<any>; total: number }>(
      `/employees/${encodeURIComponent(employeeId)}/alerts${
        query.toString() ? `?${query.toString()}` : ''
      }`
    )
  },

  employeeScreenshots(employeeId: string, params: { limit?: number; page?: number; riskLevel?: string } = {}) {
    const query = new URLSearchParams()
    if (params.limit) query.set('limit', String(params.limit))
    if (params.page) query.set('page', String(params.page))
    if (params.riskLevel) query.set('riskLevel', params.riskLevel)
    return adminRequest<{ success: boolean; screenshots: Array<any>; pagination?: any }>(
      `/employees/${encodeURIComponent(employeeId)}/screenshots${
        query.toString() ? `?${query.toString()}` : ''
      }`
    )
  },

  employeeSecurityEvents(employeeId: string, params: { limit?: number } = {}) {
    const query = new URLSearchParams()
    if (params.limit) query.set('limit', String(params.limit))
    return adminRequest<{
      success: boolean
      events: Array<any>
      fileActivity?: {
        current?: Array<any>
        timeline?: Array<any>
        alerts?: Array<any>
      }
      terminalActivity?: {
        isCurrentlyOpen?: boolean
        lastSeenAt?: string | null
        commands?: Array<any>
        blocked?: Array<any>
      }
      clipboardActivity?: {
        latest?: any
        history?: Array<any>
      }
      summary: {
        total: number
        encryptedFiles: number
        blockedAttempts: number
        terminalEvents: number
        blockedTerminalCommands?: number
        clipboardEvents?: number
        usbEvents: number
        fileEvents?: number
        sensitiveFileEvents?: number
        policyState: string
        lastUnlockTimestamp?: string | null
      }
    }>(
      `/employees/${encodeURIComponent(employeeId)}/security-events${
        query.toString() ? `?${query.toString()}` : ''
      }`
    )
  },

  employeeActionHistory(employeeId: string) {
    return adminRequest<{ success: boolean; data: Array<any> }>(
      `/employee-actions/history/${encodeURIComponent(employeeId)}`
    )
  },

  employeeLockStatus(employeeId: string) {
    return adminRequest<{
      success: boolean
      isLocked: boolean
      lockCodeId?: string | null
    }>(`/admin/employee/${encodeURIComponent(employeeId)}/lock-status`)
  },

  employeeReport(employeeId: string) {
    return adminRequest<{ success: boolean; [key: string]: any }>(
      `/reports/employee/${encodeURIComponent(employeeId)}`
    )
  },

  employeeAnalytics(employeeId: string, timeRange = 'daily') {
    return adminRequest<{ success: boolean; analytics: any }>(
      `/analytics/employee/${encodeURIComponent(employeeId)}?timeRange=${encodeURIComponent(timeRange)}`
    )
  },

  sessionSummary(employeeId: string) {
    return adminRequest<{ success: boolean; data: any }>(
      `/session-replay/session-summary/${encodeURIComponent(employeeId)}`
    )
  },

  sessionSummaryHistory(employeeId: string, limit = 5) {
    return adminRequest<{ success: boolean; summaries: any[] }>(
      `/session-replay/session-history/${encodeURIComponent(employeeId)}?limit=${encodeURIComponent(String(limit))}`
    )
  },

  sendEmployeeAlert(employeeId: string, payload: { message: string; severity?: string }) {
    return adminRequest<{ success: boolean; message: string; alertId?: string }>(
      `/employee-actions/send-alert/${encodeURIComponent(employeeId)}`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    )
  },

  shutdownEmployee(employeeId: string, payload: { reason?: string; confirm?: boolean }) {
    return adminRequest<{ success: boolean; message: string; alertId?: string }>(
      `/employee-actions/shutdown/${encodeURIComponent(employeeId)}`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    )
  },

  adminAction(
    action: 'lock' | 'unlock' | 'shutdown' | 'alert',
    employeeId: string,
    payload: Record<string, unknown> = {}
  ) {
    return adminRequest<{
      success: boolean
      status?: string
      code?: string
      lockCodeId?: string
      agentOnline?: boolean
      message?: string
      error?: string
      agentOffline?: boolean
      result?: any
    }>(
      `/admin/employee/${encodeURIComponent(employeeId)}/action`,
      {
        method: 'POST',
        body: JSON.stringify({ action, ...payload }),
      }
    )
  },
}


