const API_BASE = import.meta.env.VITE_ADMIN_API_URL || "http://localhost:5001/api";

export class AdminApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem("adminToken");
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new AdminApiError(body?.message || `Request failed (${res.status})`, res.status);
  return body as T;
}

export const adminApi = {
  login(email: string, password: string) {
    return request<{ success: boolean; token: string; admin: { username: string; email: string; role: string; permissions: string[] } }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },

  register(payload: { username: string; email: string; password: string; role: string }) {
    return request<{ success: boolean; message: string }>("/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  verify() {
    return request<{ success: boolean; admin: { username: string; email: string; role: string; permissions: string[] } }>("/auth/verify");
  },

  monitoringDashboard() {
    return request<any>("/monitoring/dashboard");
  },

  chartData(timeRange = "daily", limit = 30) {
    return request<{ success: boolean; data: Array<{ time: string; threatScore: number; alerts: number; sessions: number }> }>(`/analytics/chart-data?timeRange=${encodeURIComponent(timeRange)}&limit=${limit}`);
  },

  departments() {
    return request<{ success: boolean; departments: Array<{ name: string; employees: number; avgThreatScore: number; activeAlerts: number; riskLevel: string; trend: string }> }>("/analytics/department-risk");
  },

  departmentEmployees(department?: string) {
    const query = department ? `?department=${encodeURIComponent(department)}` : "";
    return request<{ success: boolean; employees: Array<{ employeeId: string; name: string; department: string; status: string; riskLevel?: string; itsScore?: { current?: number } }> }>(`/employees${query}`);
  },

  cases(params: { status?: string; severity?: string } = {}) {
    const query = new URLSearchParams();
    if (params.status) query.set("status", params.status);
    if (params.severity) query.set("severity", params.severity);
    return request<{ success: boolean; items: Array<{ caseId: string; status: string; severity: string; user_id?: string; createdAt: string }>; total: number }>(`/cases${query.toString() ? `?${query.toString()}` : ""}`);
  },

  caseDetail(caseId: string) {
    return request<{ success: boolean; case: any; events: any[]; evidence: any[] }>(`/cases/${caseId}`);
  },

  caseAction(caseId: string, payload: { action: string; reason?: string; outcome?: string }) {
    return request<{ success: boolean }>(`/cases/${caseId}/actions`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  evidenceAccess(artifactId: string, reasonCode: string, reasonText: string) {
    return request<{ success: boolean; artifact: { mimeType: string; ocr?: { keywords?: Array<{ word: string; count: number }> } }; data: string }>(
      `/evidence/${artifactId}/request-access`,
      {
        method: "POST",
        body: JSON.stringify({ reasonCode, reasonText }),
      }
    );
  },

  audit() {
    return request<{ success: boolean; items: Array<{ action: string; actorId: string; at: string; resourceType: string; resourceId: string; reason?: string }> }>("/audit");
  },

  config() {
    return request<{ success: boolean; resolvedConfig: Record<string, any> }>("/config");
  },

  updateConfig(config: Record<string, any>) {
    return request<{ success: boolean }>("/config", {
      method: "PUT",
      body: JSON.stringify({ scope: "global", scopeId: "global", config }),
    });
  },
};
