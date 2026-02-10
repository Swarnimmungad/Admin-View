export type Severity = "low" | "medium" | "high" | "critical";

export interface AdminUser {
  id: string;
  username: string;
  email: string;
  role: string;
  permissions: string[];
}

export interface LoginResponse {
  success: boolean;
  token: string;
  admin: AdminUser;
  message?: string;
}

export interface DashboardStats {
  totalEmployees: number;
  activeEmployees: number;
  highRiskEmployees: number;
  criticalRiskEmployees: number;
  totalAlerts: number;
  criticalAlerts: number;
  activeSessions: number;
  averageITSScore: number;
}

export interface DashboardEmployee {
  employeeId: string;
  name: string;
  department: string;
  position?: string;
  status: string;
  riskLevel?: string;
  itsScore?: { current?: number };
  lastActivity?: string;
}

export interface DashboardPayload {
  success: boolean;
  data: {
    stats: DashboardStats;
    employees: DashboardEmployee[];
    recentActivity: Array<{
      _id: string;
      timestamp: string;
      employeeId: string;
      itsScore: number;
      riskLevel: string;
    }>;
    alerts: Array<{
      _id: string;
      severity: Severity;
      category: string;
      title: string;
      description: string;
      employeeId: string;
      employeeName?: string;
      detectedAt: string;
      status: string;
    }>;
  };
}

export interface DepartmentRow {
  name: string;
  employees: number;
  avgThreatScore: number;
  riskLevel: string;
  activeAlerts: number;
  trend: string;
}

export interface DepartmentAnalyticsResponse {
  success: boolean;
  departments: DepartmentRow[];
  source?: string;
}

export interface CasesListResponse {
  success: boolean;
  items: Array<{
    caseId: string;
    org_id?: string;
    user_id?: string;
    severity: Severity;
    status: string;
    createdAt: string;
    final_score?: number;
    reasons?: string[];
    events?: string[];
    evidence?: string[];
    outcome?: string;
  }>;
  total: number;
}

export interface CaseDetailResponse {
  success: boolean;
  case: {
    caseId: string;
    severity: Severity;
    status: string;
    createdAt: string;
    updatedAt?: string;
    final_score?: number;
    reasons?: string[];
    events?: string[];
    evidence?: string[];
    actions?: Array<{
      action: string;
      actorId?: string;
      reason?: string;
      at: string;
    }>;
  };
  events: Array<{
    event_id: string;
    ts: string;
    event_type: string;
    severity: Severity;
    app_name?: string;
    window_title?: string;
    rule_signals?: Array<{ code: string; severity: Severity }>;
  }>;
  evidence: Array<{
    artifactId: string;
    createdAt: string;
    mimeType: string;
    sizeBytes: number;
    ocr?: { keywords?: Array<{ word: string; count: number; confidence?: number }> };
  }>;
}

export interface ConfigResponse {
  success: boolean;
  config: Record<string, unknown>;
}

export interface MetricItem {
  [key: string]: unknown;
}

export interface MetricsResponse {
  success: boolean;
  items: MetricItem[];
}

export interface AuditLogItem {
  _id: string;
  action: string;
  actorId?: string;
  actorRole?: string;
  resourceType?: string;
  resourceId?: string;
  reason?: string;
  at: string;
  createdAt?: string;
}

export interface AuditResponse {
  success: boolean;
  items: AuditLogItem[];
  total: number;
  page: number;
  limit: number;
}
