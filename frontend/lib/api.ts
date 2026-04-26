const normalizeEmployeeApiBase = (rawBase?: string) => {
  const trimmed = (rawBase || 'http://localhost:5000').trim().replace(/\/+$/, '');
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
};

const EMP_API_BASE = normalizeEmployeeApiBase(import.meta.env.VITE_EMPLOYEE_API_URL);

export interface EmployeeDashboardResponse {
  success: boolean;
  data: {
    employee?: {
      name?: string;
      employeeId?: string;
      department?: string;
    };
    parameters?: {
      safeParameters?: {
        typingSpeed?: { value?: number };
        mouseSpeed?: { value?: number };
        sessionDuration?: { value?: number };
        appUsageTime?: { topApps?: Array<{ name?: string; time?: number; category?: string }> };
      };
      systemStatus?: {
        monitoringActive?: boolean;
        lastSync?: string;
      };
      wellnessIndicators?: {
        focusLevel?: string;
      };
    };
    currentSession?: {
      sessionId?: string;
      startTime?: string;
      duration?: number;
      status?: string;
      stats?: {
        totalKeystroke?: number;
        totalMouseClicks?: number;
        dataPointsCollected?: number;
      };
    } | null;
    monitoringStatus?: {
      behavioralTracking?: boolean;
      screenshotFrequency?: number;
      privacyMode?: boolean;
    };
    lastUpdated?: string;
  };
}

export interface VisibleParameterItem {
  key: string;
  label: string;
  group: string;
  unit?: string;
  enabled?: boolean;
}

export interface EmployeeVisibleParametersResponse {
  success: boolean;
  items: VisibleParameterItem[];
  values: Record<string, string | number | null>;
  note?: string;
}

export interface EmployeeAlertItem {
  _id: string;
  employeeId: string;
  message: string;
  severity?: string;
  sentBy?: string;
  sentAt?: string;
  read?: boolean;
}

export interface EmployeeRegisterResponse {
  success: boolean;
  message: string;
  employee: {
    id: string;
    employeeId: string;
    name: string;
    email: string;
    department: string;
    position: string;
    status: string;
  };
}

export class EmployeeApiError extends Error {
  status: number;
  code?: string;
  payload?: any;

  constructor(message: string, status: number, code?: string, payload?: any) {
    super(message);
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

export const getDeviceId = () => {
  const stableKey = 'adminview_device_id';
  const legacyKey = 'deviceId';
  const stored =
    typeof window !== 'undefined'
      ? localStorage.getItem(stableKey) || localStorage.getItem(legacyKey)
      : null;
  if (stored) return stored;
  const created = `dev_${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Date.now()}`;
  if (typeof window !== 'undefined') {
    localStorage.setItem(stableKey, created);
    localStorage.setItem(legacyKey, created);
  }
  return created;
};

const getStoredSessionId = () =>
  typeof window !== 'undefined' ? localStorage.getItem('employeeSessionId') : null;

export const setStoredSessionId = (sessionId?: string | null) => {
  if (typeof window === 'undefined') return;
  if (sessionId) {
    localStorage.setItem('employeeSessionId', sessionId);
  } else {
    localStorage.removeItem('employeeSessionId');
  }
};

async function employeeRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  const sessionId = getStoredSessionId();
  const response = await fetch(`${EMP_API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'X-Device-Id': getDeviceId(),
      ...(sessionId ? { 'X-Session-Id': sessionId } : {}),
      ...(options.headers || {}),
    },
    cache: 'no-store',
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new EmployeeApiError(
      payload?.message || `Request failed (${response.status})`,
      response.status,
      payload?.code,
      payload
    );
  }

  return payload as T;
}

export const employeeApi = {
  register(payload: {
    employeeId?: string;
    name: string;
    email: string;
    password: string;
    department: string;
    position: string;
  }) {
    return employeeRequest<EmployeeRegisterResponse>(
      '/auth/register/employee',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  login(email: string, password: string) {
    return employeeRequest<{ success: boolean; token: string; user: { name: string; employeeId: string; department: string; email: string } }>(
      '/auth/employee/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      }
    );
  },

  verify() {
    return employeeRequest<{
      valid: boolean;
      user?: { name?: string; employeeId?: string; department?: string; email?: string };
      userType?: string;
    }>('/auth/verify');
  },

  dashboard() {
    return employeeRequest<EmployeeDashboardResponse>('/employee/dashboard');
  },

  startSession(payload: {
    camera_available?: boolean;
    camera_disabled_reason?: string;
  } = {}) {
    return employeeRequest<{ success: boolean; sessionId: string; startTime: string }>('/tracking/session/start', {
      method: 'POST',
      body: JSON.stringify({
        platform: 'web',
        screenResolution: `${window.screen.width}x${window.screen.height}`,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        camera_available: payload.camera_available ?? false,
        camera_disabled_reason: payload.camera_disabled_reason || 'not_initialized',
      }),
    });
  },

  submitTracking(payload: Record<string, unknown>) {
    return employeeRequest<{
      success: boolean;
      sessionId?: string;
      message?: string;
      riskLevel?: string;
      processingTimeMs?: number;
    }>('/tracking/submit', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async uploadScreenFrame(payload: {
    imageBlob: Blob;
    eventId: string;
    triggerType?: string;
    captureType?: "screen" | "webcam";
    deviceId?: string;
    sessionId?: string;
  }) {
    const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
    const deviceId = payload.deviceId || getDeviceId();
    const form = new FormData();
    form.append("image", payload.imageBlob, `frame-${Date.now()}.jpg`);
    form.append("eventId", payload.eventId);
    form.append("triggerType", payload.triggerType || "critical_rule");
    form.append("captureType", payload.captureType || "screen");
    form.append("deviceId", deviceId);
    if (payload.sessionId) {
      form.append("sessionId", payload.sessionId);
    }

    const response = await fetch(`${EMP_API_BASE}/analysis/frame`, {
      method: "POST",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "X-Device-Id": deviceId,
      },
      body: form,
      cache: "no-store",
    });

    const payloadJson = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new EmployeeApiError(
        payloadJson?.message || `Request failed (${response.status})`,
        response.status,
        payloadJson?.code
      );
    }
    return payloadJson as { success: boolean; processingRunId?: string };
  },

  consentStatus(deviceId = getDeviceId()) {
    return employeeRequest<{
      success: boolean;
      policyVersion?: string;
      consentRequired: boolean;
      consentEnabled: boolean;
      scopes?: { screenshots?: boolean; webcam?: boolean };
    }>(`/consent/status?deviceId=${encodeURIComponent(deviceId)}`);
  },

  submitMood(payload: {
    employeeId: string;
    sessionId: string;
    moodSignal: {
      dominantEmotion: string;
      stressIndicator: number;
      engagementLevel: number;
      anomalyFlag: boolean;
      confidence: number;
    };
    timestamp: number;
  }) {
    return employeeRequest<{ success: boolean }>('/tracking/mood', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  visibleParameters() {
    return employeeRequest<EmployeeVisibleParametersResponse>('/employee/visible-parameters');
  },

  alerts() {
    return employeeRequest<{ success: boolean; alerts: EmployeeAlertItem[] }>('/employee/alerts');
  },

  markAlertRead(alertId: string) {
    return employeeRequest<{ success: boolean }>(`/employee/alerts/${encodeURIComponent(alertId)}/read`, {
      method: 'POST',
    });
  },

  agentBootstrap(deviceId = getDeviceId()) {
    return employeeRequest<{
      success: boolean;
      agent_token: string;
      agent_refresh_token?: string;
      expires_in_sec: number;
      employeeId: string;
      device_policy?: {
        require_camera?: boolean;
        allowed_signals?: string[];
      };
    }>('/agent/bootstrap', {
      method: 'POST',
      body: JSON.stringify({ deviceId }),
    });
  },

  enableConsent(
    deviceId = getDeviceId(),
    scopes: { screenshots?: boolean; webcam?: boolean } = {
      screenshots: true,
      webcam: false,
    }
  ) {
    return employeeRequest<{ success: boolean }>(
      '/consent/enable',
      {
        method: 'POST',
        body: JSON.stringify({
          deviceId,
          scopes,
        }),
      }
    );
  },

  updateConsent(
    deviceId = getDeviceId(),
    scopes: { screenshots?: boolean; webcam?: boolean } = {
      screenshots: false,
      webcam: false,
    }
  ) {
    return employeeRequest<{
      success: boolean;
      consent?: {
        consentEnabled?: boolean;
        scopes?: { screenshots?: boolean; webcam?: boolean };
      };
    }>('/consent/update', {
      method: 'POST',
      body: JSON.stringify({ deviceId, scopes }),
    });
  },

  disableConsent(deviceId = getDeviceId()) {
    return employeeRequest<{ success: boolean }>(
      '/consent/disable',
      {
        method: 'POST',
        body: JSON.stringify({ deviceId }),
      }
    );
  },
};



