const API_BASE_URL =
  import.meta.env.VITE_ADMIN_API_URL || "http://localhost:5001/api";

class AdminViewAPI {
  private getToken() {
    return localStorage.getItem("adminToken");
  }

  private getAuthHeaders() {
    const token = this.getToken();
    return {
      "Content-Type": "application/json",
      Authorization: token ? `Bearer ${token}` : "",
    };
  }

  private async makeRequest(endpoint: string, options: RequestInit = {}) {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers: {
        ...this.getAuthHeaders(),
        ...(options.headers || {}),
      },
    });

    const isJson = response.headers
      .get("content-type")
      ?.includes("application/json");
    const body = isJson ? await response.json() : null;

    if (!response.ok) {
      const message =
        body?.message || body?.error || `HTTP error! status: ${response.status}`;
      throw new Error(message);
    }

    return body;
  }

  async getDashboardData() {
    return this.makeRequest("/monitoring/dashboard");
  }

  async getChartData(timeRange = "daily", limit = 30) {
    return this.makeRequest(
      `/analytics/chart-data?timeRange=${timeRange}&limit=${limit}`
    );
  }

  async getAnalyticsOverview(timeRange = "daily") {
    try {
      return await this.getChartData(timeRange, 30);
    } catch {
      return this.makeRequest(`/analytics/overview?timeRange=${timeRange}`);
    }
  }

  async getEmployeeDetails(employeeId: string) {
    return this.makeRequest(`/employees/${employeeId}`);
  }

  async getEmployeeScreenshots(employeeId: string, limit = 20) {
    return this.makeRequest(`/employees/${employeeId}/screenshots?limit=${limit}`);
  }

  async getEmployeeTrackingData(employeeId: string, limit = 50) {
    return this.makeRequest(`/employees/${employeeId}/tracking-data?limit=${limit}`);
  }

  async getCases(params: {
    status?: string;
    severity?: string;
    page?: number;
    limit?: number;
  } = {}) {
    const query = new URLSearchParams();
    if (params.status) query.set("status", params.status);
    if (params.severity) query.set("severity", params.severity);
    if (params.page) query.set("page", String(params.page));
    if (params.limit) query.set("limit", String(params.limit));
    return this.makeRequest(`/cases?${query.toString()}`);
  }

  async getCaseById(caseId: string) {
    return this.makeRequest(`/cases/${caseId}`);
  }

  async caseAction(
    caseId: string,
    payload: { action: string; reason?: string; outcome?: string }
  ) {
    return this.makeRequest(`/cases/${caseId}/actions`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  async viewEvidence(artifactId: string, reason?: string) {
    return this.makeRequest(`/evidence/${artifactId}/request-access`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  }

  async getConfig() {
    return this.makeRequest("/config");
  }

  async updateConfig(config: unknown) {
    return this.makeRequest("/config", {
      method: "PUT",
      body: JSON.stringify({ scope: "global", scopeId: "global", config }),
    });
  }

  async getDriftMetrics() {
    return this.makeRequest("/metrics/drift");
  }

  async getAlertFatigue() {
    return this.makeRequest("/metrics/alert-fatigue");
  }

  async getAdminProfile() {
    return this.makeRequest("/auth/profile");
  }

  async updateAdminProfile(profileData: unknown) {
    return this.makeRequest("/auth/profile", {
      method: "PUT",
      body: JSON.stringify(profileData),
    });
  }

  async getSystemStats() {
    return this.makeRequest("/auth/system-stats");
  }

  async getAlerts(
    params: {
      page?: number;
      limit?: number;
      severity?: string;
      status?: string;
      employeeId?: string;
    } = {}
  ) {
    const queryString = new URLSearchParams({
      page: String(params.page || 1),
      limit: String(params.limit || 20),
      ...(params.severity && { severity: params.severity }),
      ...(params.status && { status: params.status }),
      ...(params.employeeId && { employeeId: params.employeeId }),
    }).toString();

    const payload = await this.makeRequest(`/alerts?${queryString}`);

    if (payload?.data?.alerts) {
      return {
        success: true,
        alerts: payload.data.alerts,
        pagination: payload.data.pagination || null,
        raw: payload,
      };
    }

    if (Array.isArray(payload?.alerts)) {
      return payload;
    }

    return { success: false, alerts: [], raw: payload };
  }

  async acknowledgeAlert(alertId: string) {
    return this.makeRequest(`/alerts/${alertId}/acknowledge`, {
      method: "PATCH",
    });
  }

  async blockEmployee(employeeId: string, reason = "Security concern") {
    return this.makeRequest(`/actions/block/${employeeId}`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  }

  async sendAlert(employeeId: string, message: string, severity = "medium") {
    return this.makeRequest(`/actions/alert/${employeeId}`, {
      method: "POST",
      body: JSON.stringify({ message, severity }),
    });
  }
}

const adminViewAPI = new AdminViewAPI();

export default adminViewAPI;
export { adminViewAPI };
