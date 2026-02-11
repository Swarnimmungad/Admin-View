const ADMIN_API_BASE = process.env.NEXT_PUBLIC_ADMIN_API_URL || 'http://localhost:5001/api'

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
  window.location.replace('/admin/login')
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

  dashboard() {
    return adminRequest<{ success: boolean; data: any }>('/monitoring/dashboard')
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

  cases(params: { status?: string; severity?: string; page?: number; limit?: number } = {}) {
    const query = new URLSearchParams()
    if (params.status) query.set('status', params.status)
    if (params.severity) query.set('severity', params.severity)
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

  audit(params: { action?: string; actorId?: string; resourceType?: string; page?: number; limit?: number } = {}) {
    const query = new URLSearchParams()
    if (params.action) query.set('action', params.action)
    if (params.actorId) query.set('actorId', params.actorId)
    if (params.resourceType) query.set('resourceType', params.resourceType)
    if (params.page) query.set('page', String(params.page))
    if (params.limit) query.set('limit', String(params.limit))
    return adminRequest<{ success: boolean; items: Array<any>; total?: number }>(
      `/audit${query.toString() ? `?${query.toString()}` : ''}`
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
}
