import type {
  AuditResponse,
  CaseDetailResponse,
  CasesListResponse,
  ConfigResponse,
  DashboardPayload,
  DepartmentAnalyticsResponse,
  LoginResponse,
  MetricsResponse,
} from "@/types/api";

const API_BASE_URL =
  import.meta.env.VITE_ADMIN_API_URL || "http://localhost:5001/api";

class ApiClient {
  private get token() {
    return localStorage.getItem("adminToken");
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        ...(options.headers || {}),
      },
    });

    const body = await response.json().catch(() => ({}));

    if (!response.ok) {
      const message = body?.message || `Request failed (${response.status})`;
      throw new Error(message);
    }

    return body as T;
  }

  login(email: string, password: string) {
    return this.request<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  }

  verify() {
    return this.request<{ success: boolean; admin: unknown }>("/auth/verify");
  }

  dashboard() {
    return this.request<DashboardPayload>("/monitoring/dashboard");
  }

  chartData(timeRange = "daily", limit = 30) {
    return this.request<{ success: boolean; data: Array<{ time: string; threatScore: number; alerts: number; sessions: number }> }>(
      `/analytics/chart-data?timeRange=${encodeURIComponent(timeRange)}&limit=${limit}`
    );
  }

  departmentRisk() {
    return this.request<DepartmentAnalyticsResponse>("/analytics/department-risk");
  }

  employees(params: { department?: string } = {}) {
    const query = new URLSearchParams();
    if (params.department) query.set("department", params.department);
    return this.request<{ success: boolean; employees: Array<{ employeeId: string; name: string; department: string; itsScore?: { current?: number } }> }>(
      `/employees${query.toString() ? `?${query.toString()}` : ""}`
    );
  }

  employee(employeeId: string) {
    return this.request<{ success: boolean; employee: unknown }>(`/employees/${employeeId}`);
  }

  employeeTracking(employeeId: string, limit = 25) {
    return this.request<{ success: boolean; data: unknown[] }>(`/employees/${employeeId}/tracking-data?limit=${limit}`);
  }

  employeeSessions(employeeId: string, limit = 25) {
    return this.request<{ success: boolean; sessions: unknown[] }>(`/employees/${employeeId}/sessions?limit=${limit}`);
  }

  cases(params: { status?: string; severity?: string; page?: number; limit?: number } = {}) {
    const query = new URLSearchParams();
    if (params.status) query.set("status", params.status);
    if (params.severity) query.set("severity", params.severity);
    if (params.page) query.set("page", String(params.page));
    if (params.limit) query.set("limit", String(params.limit));
    return this.request<CasesListResponse>(`/cases${query.toString() ? `?${query.toString()}` : ""}`);
  }

  caseDetail(caseId: string) {
    return this.request<CaseDetailResponse>(`/cases/${caseId}`);
  }

  caseAction(caseId: string, payload: { action: string; reason?: string; outcome?: string }) {
    return this.request<{ success: boolean }>(`/cases/${caseId}/actions`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  evidenceAccess(artifactId: string, reasonCode: string, reasonText: string) {
    return this.request<{
      success: boolean;
      artifact: { artifactId: string; mimeType: string; ocr?: { keywords?: Array<{ word: string; count: number }> } };
      data: string;
    }>(`/evidence/${artifactId}/request-access`, {
      method: "POST",
      body: JSON.stringify({ reasonCode, reasonText }),
    });
  }

  config() {
    return this.request<ConfigResponse>("/config");
  }

  updateConfig(config: Record<string, unknown>) {
    return this.request<ConfigResponse>("/config", {
      method: "PUT",
      body: JSON.stringify({ scope: "global", scopeId: "global", config }),
    });
  }

  driftMetrics() {
    return this.request<MetricsResponse>("/metrics/drift");
  }

  alertFatigue() {
    return this.request<MetricsResponse>("/metrics/alert-fatigue");
  }

  audit(params: { action?: string; actorId?: string; from?: string; to?: string; page?: number; limit?: number } = {}) {
    const query = new URLSearchParams();
    if (params.action) query.set("action", params.action);
    if (params.actorId) query.set("actorId", params.actorId);
    if (params.from) query.set("from", params.from);
    if (params.to) query.set("to", params.to);
    if (params.page) query.set("page", String(params.page));
    if (params.limit) query.set("limit", String(params.limit));
    return this.request<AuditResponse>(`/audit${query.toString() ? `?${query.toString()}` : ""}`);
  }
}

export const apiClient = new ApiClient();
