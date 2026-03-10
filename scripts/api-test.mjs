import http from 'http';
import { randomUUID } from 'crypto';

const EMP_BASE = 'http://localhost:5000';
const ADMIN_BASE = 'http://localhost:5001';

let passed = 0, failed = 0, skipped = 0;
const failures = [];
let fixedAndPassingEmp = 0;
let fixedAndPassingAdmin = 0;

const routeInventory = {
  employee: [
    'GET /health public backend/server.js',
    'GET /health/kafka public backend/server.js',
    'GET /api public backend/server.js',
    'POST /api/auth/employee/login public backend/routes/auth.js',
    'POST /api/auth/register/employee public backend/routes/auth.js',
    'GET /api/auth/verify public-token backend/routes/auth.js',
    'POST /api/auth/refresh public backend/routes/auth.js',
    'POST /api/auth/logout public backend/routes/auth.js',
    'POST /api/auth/change-password auth backend/routes/auth.js',
    'POST /api/agent/secure-login public backend/routes/agentRoutes.js',
    'POST /api/agent/bootstrap auth backend/routes/agentRoutes.js',
    'POST /api/agent/refresh public backend/routes/agentRoutes.js',
    'GET /api/agent/policy auth backend/routes/agentRoutes.js',
    'POST /api/agent/heartbeat auth-or-signature backend/routes/agentRoutes.js',
    'POST /api/agent/telemetry auth-or-signature backend/routes/agentRoutes.js',
    'POST /api/artifacts/capture auth multipart backend/routes/artifacts.js',
    'POST /api/artifacts/frame auth multipart backend/routes/artifacts.js',
    'POST /api/analysis/capture auth multipart backend/routes/artifacts.js',
    'POST /api/analysis/frame auth multipart backend/routes/artifacts.js',
    'POST /api/screencap/capture auth multipart backend/routes/artifacts.js',
    'POST /api/screencap/frame auth multipart backend/routes/artifacts.js',
    'GET /api/automation/status auth backend/routes/automation.js',
    'GET /api/consent/status auth backend/routes/consent.js',
    'POST /api/consent/enable auth backend/routes/consent.js',
    'POST /api/consent/disable auth backend/routes/consent.js',
    'POST /api/consent/update auth backend/routes/consent.js',
    'GET /api/employee/dashboard auth backend/routes/employee.js',
    'GET /api/employee/visible-parameters auth backend/routes/employee.js',
    'GET /api/employee/parameters/history auth backend/routes/employee.js',
    'GET /api/employee/profile auth backend/routes/employee.js',
    'PATCH /api/employee/preferences auth backend/routes/employee.js',
    'GET /api/employee/wellness auth backend/routes/employee.js',
    'GET /api/employee/session/current auth backend/routes/employee.js',
    'GET /api/employee/insights auth backend/routes/employee.js',
    'GET /api/monitoring/status auth backend/routes/security.js',
    'GET /api/security/decryption-key auth backend/routes/security.js',
    'POST /api/internal/session/lock internal backend/routes/internalSession.js',
    'POST /api/internal/session/terminate internal backend/routes/internalSession.js',
    'POST /api/tracking/submit auth backend/routes/tracking.js',
    'POST /api/tracking/screenshot auth multipart backend/routes/tracking.js',
    'GET /api/tracking/screenshots/:type auth backend/routes/tracking.js',
    'POST /api/tracking/session/start auth backend/routes/tracking.js',
    'POST /api/tracking/mood auth backend/routes/tracking.js',
    'POST /api/tracking/session/end auth backend/routes/tracking.js',
    'POST /api/tracking/heartbeat auth backend/routes/tracking.js',
    'POST /api/tracking/session/pause auth backend/routes/tracking.js',
    'POST /api/tracking/session/resume auth backend/routes/tracking.js',
    'POST /api/inngest inngest backend/server.js'
  ],
  admin: [
    'GET /health public admin/backend/server.js',
    'GET /api/scheduler/status public admin/backend/server.js',
    'GET /api/system/info public admin/backend/server.js',
    'GET /api/sync/status public admin/backend/server.js',
    'POST /api/auth/register public admin/backend/routes/adminAuth.js',
    'POST /api/auth/login public admin/backend/routes/adminAuth.js',
    'GET /api/auth/verify token admin/backend/routes/adminAuth.js',
    'POST /api/auth/refresh public admin/backend/routes/adminAuth.js',
    'POST /api/auth/logout public admin/backend/routes/adminAuth.js',
    'GET /api/auth/profile auth admin/backend/routes/adminAuth.js',
    'PUT /api/auth/profile auth admin/backend/routes/adminAuth.js',
    'PUT /api/auth/change-password auth admin/backend/routes/adminAuth.js',
    'GET /api/auth/system-stats auth admin/backend/routes/adminAuth.js',
    'POST /api/auth/setup public admin/backend/routes/adminAuth.js',
    'GET /api/analytics/overview auth admin/backend/routes/analytics.js',
    'GET /api/analytics/chart-data auth admin/backend/routes/analytics.js',
    'GET /api/analytics/department-risk auth admin/backend/routes/analytics.js',
    'GET /api/analytics/employee/:employeeId auth admin/backend/routes/analytics.js',
    'GET /api/cases auth admin/backend/routes/cases.js',
    'GET /api/cases/:caseId auth admin/backend/routes/cases.js',
    'POST /api/cases/:caseId/action auth admin/backend/routes/cases.js',
    'GET /api/audit auth+rbac admin/backend/routes/audit.js',
    'GET /api/config auth+rbac admin/backend/routes/config.js',
    'PUT /api/config auth+rbac admin/backend/routes/config.js',
    'GET /api/employees auth admin/backend/routes/employee.js',
    'GET /api/employees/:employeeId auth admin/backend/routes/employee.js',
    'GET /api/employees/:employeeId/tracking-data auth admin/backend/routes/employee.js',
    'GET /api/employees/:employeeId/screenshots auth admin/backend/routes/employee.js',
    'GET /api/employees/:employeeId/sessions auth admin/backend/routes/employee.js',
    'GET /api/employees/:employeeId/security-events auth admin/backend/routes/employee.js',
    'PUT /api/employees/:employeeId/settings auth admin/backend/routes/employee.js',
    'GET /api/employees/:employeeId/alerts auth admin/backend/routes/employee.js',
    'POST /api/employees/:employeeId/block auth admin/backend/routes/employee.js',
    'POST /api/employees/:employeeId/unblock auth admin/backend/routes/employee.js',
    'POST /api/admin/actions/alert/:employeeId auth admin/backend/routes/employeeActions.js',
    'POST /api/admin/actions/send-alert/:employeeId auth admin/backend/routes/employeeActions.js',
    'POST /api/admin/actions/lock/:employeeId auth admin/backend/routes/employeeActions.js',
    'POST /api/admin/actions/shutdown/:employeeId auth admin/backend/routes/employeeActions.js',
    'GET /api/admin/actions/history/:employeeId auth admin/backend/routes/employeeActions.js',
    'POST /api/evidence/upload auth admin/backend/routes/evidence.js',
    'GET /api/metrics/overview auth admin/backend/routes/metrics.js',
    'GET /api/metrics/risk-trends auth admin/backend/routes/metrics.js',
    'GET /api/monitoring/dashboard auth admin/backend/routes/monitoring.js',
    'GET /api/monitoring/activity auth admin/backend/routes/monitoring.js',
    'GET /api/monitoring/system-health auth admin/backend/routes/monitoring.js',
    'GET /api/monitoring/active-sessions auth admin/backend/routes/monitoring.js',
    'GET /api/monitoring/high-risk auth admin/backend/routes/monitoring.js',
    'GET /api/monitoring/realtime-stats auth admin/backend/routes/monitoring.js',
    'GET /api/monitoring/department-analytics auth admin/backend/routes/monitoring.js',
    'GET /api/reports/threat-summary auth admin/backend/routes/reports.js',
    'GET /api/reports/employee/:employeeId auth admin/backend/routes/reports.js',
    'GET /api/session-replay/session-summary/:employeeId/:sessionId auth admin/backend/routes/sessionReplay.js',
    'POST /api/ai-assistant/chat auth admin/backend/routes/aiAssistant.js',
    'GET /api/visual/screenshot/:screenshotId token admin/backend/routes/visual.js',
    'GET /api/visual/screenshot-data/:screenshotId token admin/backend/routes/visual.js',
    'GET /api/alerts auth admin/backend/routes/alerts.js',
    'GET /api/alerts/:alertId auth admin/backend/routes/alerts.js',
    'PATCH /api/alerts/:alertId/acknowledge auth admin/backend/routes/alerts.js',
    'POST /api/alerts/bulk-acknowledge auth admin/backend/routes/alerts.js',
    'POST /api/alerts/acknowledge-all auth admin/backend/routes/alerts.js',
    'PATCH /api/alerts/:alertId/status auth admin/backend/routes/alerts.js',
    'PATCH /api/alerts/:alertId/assign auth admin/backend/routes/alerts.js',
    'PATCH /api/alerts/:alertId/resolve auth admin/backend/routes/alerts.js',
    'GET /api/alerts/stats/overview auth admin/backend/routes/alerts.js'
  ]
};

async function request(method, base, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, base);
    const payload = body ? JSON.stringify(body) : null;
    const options = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers: {
        'Content-Type': 'application/json',
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...headers,
      },
    };
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data), headers: res.headers });
        } catch {
          resolve({ status: res.statusCode, body: data, headers: res.headers });
        }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function multipartRequest(method, base, path, fields, file, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, base);
    const boundary = `----AdminView${randomUUID()}`;
    const chunks = [];
    for (const [key, value] of Object.entries(fields || {})) {
      chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));
    }
    if (file) {
      chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${file.fieldName}"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`));
      chunks.push(Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content));
      chunks.push(Buffer.from('\r\n'));
    }
    chunks.push(Buffer.from(`--${boundary}--\r\n`));
    const payload = Buffer.concat(chunks);
    const options = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': payload.length,
        ...headers,
      },
    };
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(data), headers: res.headers });
        } catch {
          resolve({ status: res.statusCode, body: data, headers: res.headers });
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function pass(name, fixed = false, backend = null) {
  passed++;
  if (fixed && backend === 'employee') fixedAndPassingEmp++;
  if (fixed && backend === 'admin') fixedAndPassingAdmin++;
  console.log(`  ? PASS  ${name}`);
}
function fail(name, status, body) {
  failed++;
  failures.push({ name, status, body });
  console.log(`  ? FAIL  ${name}`);
  console.log(`         Status: ${status}`);
  console.log(`         Body:   ${JSON.stringify(body).slice(0, 400)}`);
}
function skip(name, reason) {
  skipped++;
  console.log(`  ?  SKIP  ${name}  (${reason})`);
}

function authHeader(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function ok(name, response, allowedStatuses, predicate = null, fixed = false, backend = null) {
  if (!allowedStatuses.includes(response.status)) return fail(name, response.status, response.body);
  if (predicate && !predicate(response.body, response.status)) return fail(name, response.status, response.body);
  return pass(name, fixed, backend);
}

const state = {
  empToken: null,
  adminToken: null,
  empUser: null,
  adminUser: null,
  sessionId: null,
  employeeId: null,
  deviceId: `dev_${Date.now()}`,
  adminEmail: `codex_admin_${Date.now()}@test.com`,
  empEmail: `codex_emp_${Date.now()}@test.com`,
  adminPassword: 'Admin@1234',
  empPassword: 'Test@1234',
};

async function run() {
  console.log('Discovered employee endpoints:', routeInventory.employee.length);
  console.log('Discovered admin endpoints:', routeInventory.admin.length);
  console.log('');

  ok('EMP GET /health', await request('GET', EMP_BASE, '/health'), [200], (body) => body?.status === 'OK' || body?.healthy === true);
  ok('ADMIN GET /health', await request('GET', ADMIN_BASE, '/health'), [200], (body) => body?.status === 'healthy' || body?.status === 'OK');
  ok('EMP GET /api', await request('GET', EMP_BASE, '/api'), [200], (body) => !!body?.service);
  ok('ADMIN GET /api/system/info', await request('GET', ADMIN_BASE, '/api/system/info'), [200]);
  ok('ADMIN GET /api/scheduler/status', await request('GET', ADMIN_BASE, '/api/scheduler/status'), [200]);
  ok('ADMIN GET /api/sync/status', await request('GET', ADMIN_BASE, '/api/sync/status'), [200]);

  const empRegister = await request('POST', EMP_BASE, '/api/auth/register/employee', {
    name: 'Codex Employee',
    email: state.empEmail,
    password: state.empPassword,
    department: 'Development',
    position: 'Engineer',
  });
  ok('EMP POST /api/auth/register/employee', empRegister, [201], (body) => body?.success === true && !!body?.employee?.employeeId);
  state.employeeId = empRegister.body?.employee?.employeeId;

  const empLogin = await request('POST', EMP_BASE, '/api/auth/employee/login', {
    email: state.empEmail,
    password: state.empPassword,
  });
  ok('EMP POST /api/auth/employee/login', empLogin, [200], (body) => typeof body?.token === 'string');
  state.empToken = empLogin.body?.token || null;
  state.empUser = empLogin.body?.user || null;
  state.employeeId = state.employeeId || state.empUser?.employeeId || 'EMP-2025-001';

  const adminRegister = await request('POST', ADMIN_BASE, '/api/auth/register', {
    username: `codexadmin${Date.now()}`,
    email: state.adminEmail,
    password: state.adminPassword,
    role: 'super-admin',
    permissions: ['CASE_VIEW','MONITORING_VIEW','CASE_ACTION','CONFIG_MANAGE','EVIDENCE_VIEW','USER_MANAGE'],
    managedDepartments: ['Development'],
  });
  ok('ADMIN POST /api/auth/register', adminRegister, [201], (body) => body?.success === true && !!body?.admin?.id);

  const adminLogin = await request('POST', ADMIN_BASE, '/api/auth/login', {
    email: state.adminEmail,
    password: state.adminPassword,
  });
  ok('ADMIN POST /api/auth/login', adminLogin, [200], (body) => typeof body?.token === 'string');
  state.adminToken = adminLogin.body?.token || null;

  if (!state.empToken) {
    const reason = 'employee login failed — cannot test authenticated employee endpoints';
    [
      '/api/auth/verify','/api/consent/status','/api/consent/enable','/api/employee/dashboard','/api/employee/profile','/api/employee/visible-parameters','/api/tracking/session/start','/api/tracking/submit','/api/analysis/frame','/api/tracking/mood','/api/tracking/session/end','/api/automation/status','/api/monitoring/status','/api/security/decryption-key'
    ].forEach((route) => skip(`EMP authenticated ${route}`, reason));
  } else {
    ok('EMP GET /api/auth/verify', await request('GET', EMP_BASE, '/api/auth/verify', null, authHeader(state.empToken)), [200], (body) => body?.valid === true);
    ok('EMP GET /api/consent/status', await request('GET', EMP_BASE, `/api/consent/status?deviceId=${encodeURIComponent(state.deviceId)}`, null, { ...authHeader(state.empToken), 'X-Device-Id': state.deviceId }), [200], (body) => body?.success === true);
    ok('EMP POST /api/consent/enable', await request('POST', EMP_BASE, '/api/consent/enable', { deviceId: state.deviceId, scopes: { screenshots: true, webcam: false } }, { ...authHeader(state.empToken), 'X-Device-Id': state.deviceId }), [200], (body) => body?.success === true);
    ok('EMP POST /api/consent/update', await request('POST', EMP_BASE, '/api/consent/update', { deviceId: state.deviceId, scopes: { screenshots: true, webcam: false } }, { ...authHeader(state.empToken), 'X-Device-Id': state.deviceId }), [200], (body) => body?.success === true);
    ok('EMP GET /api/employee/dashboard', await request('GET', EMP_BASE, '/api/employee/dashboard', null, { ...authHeader(state.empToken), 'X-Device-Id': state.deviceId }), [200], (body) => body?.success === true && !!body?.data?.employee);
    ok('EMP GET /api/employee/profile', await request('GET', EMP_BASE, '/api/employee/profile', null, authHeader(state.empToken)), [200], (body) => body?.success === true);
    ok('EMP GET /api/employee/visible-parameters', await request('GET', EMP_BASE, '/api/employee/visible-parameters', null, authHeader(state.empToken)), [200], (body) => body?.success === true && Array.isArray(body?.items));
    ok('EMP GET /api/employee/wellness', await request('GET', EMP_BASE, '/api/employee/wellness', null, authHeader(state.empToken)), [200]);
    ok('EMP GET /api/employee/insights', await request('GET', EMP_BASE, '/api/employee/insights', null, authHeader(state.empToken)), [200]);
    ok('EMP GET /api/employee/session/current', await request('GET', EMP_BASE, '/api/employee/session/current', null, authHeader(state.empToken)), [200]);
    ok('EMP PATCH /api/employee/preferences', await request('PATCH', EMP_BASE, '/api/employee/preferences', { preferences: { theme: 'dark', language: 'en' } }, authHeader(state.empToken)), [200], (body) => body?.success === true);
    ok('EMP GET /api/automation/status', await request('GET', EMP_BASE, '/api/automation/status', null, authHeader(state.empToken)), [200]);
    ok('EMP GET /api/monitoring/status', await request('GET', EMP_BASE, '/api/monitoring/status', null, authHeader(state.empToken)), [200]);
    const sessionStart = await request('POST', EMP_BASE, '/api/tracking/session/start', {
      platform: 'web',
      screenResolution: '1920x1080',
      timezone: 'Asia/Calcutta',
      deviceId: state.deviceId,
      camera_available: false,
      camera_disabled_reason: 'api_test',
    }, { ...authHeader(state.empToken), 'X-Device-Id': state.deviceId });
    ok('EMP POST /api/tracking/session/start', sessionStart, [200], (body) => body?.success === true && typeof body?.sessionId === 'string');
    state.sessionId = sessionStart.body?.sessionId || null;

    ok('EMP GET /api/security/decryption-key', await request('GET', EMP_BASE, '/api/security/decryption-key', null, { ...authHeader(state.empToken), 'X-Device-Id': state.deviceId }), [200,403], (body, status) => status === 200 ? body?.success === true : body?.code === 'MONITORING_INACTIVE');
    ok('EMP POST /api/tracking/heartbeat warmup', await request('POST', EMP_BASE, '/api/tracking/heartbeat', { sessionId: state.sessionId, status: 'active' }, authHeader(state.empToken)), [200], (body) => body?.success === true);
    ok('EMP GET /api/security/decryption-key active session', await request('GET', EMP_BASE, '/api/security/decryption-key', null, { ...authHeader(state.empToken), 'X-Device-Id': state.deviceId }), [200,403], (body, status) => status === 200 ? body?.success === true : body?.code === 'MONITORING_INACTIVE');

    const trackingSubmit = await request('POST', EMP_BASE, '/api/tracking/submit', {
      sessionId: state.sessionId,
      deviceId: state.deviceId,
      keystrokeDynamics: { typingSpeed: 42 },
      mouseMovement: { speed: 18 },
      sessionData: { duration: 120 },
      behavior: { activeWindowTitle: 'Browser', activeMs: 120000, idleMs: 1000 },
    }, { ...authHeader(state.empToken), 'X-Device-Id': state.deviceId, 'X-Session-ID': state.sessionId || '' });
    ok('EMP POST /api/tracking/submit', trackingSubmit, [200,202,503], (body, status) => status === 503 ? body?.serviceDown === true && body?.code === 'ML_MODEL_UNAVAILABLE' : body?.success === true);

    const tinyJpg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAkGBxAQEBUQEBAVFRUVFRUVFRUVFRUVFRUVFRUXFhUVFRUYHSggGBolHRUVITEhJSkrLi4uFx8zODMsNygtLisBCgoKDg0OGxAQGy0lICUtLS0tLS8tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLS0tLf/AABEIAAEAAgMBIgACEQEDEQH/xAAXAAEAAwAAAAAAAAAAAAAAAAAAAQIF/8QAFhEBAQEAAAAAAAAAAAAAAAAAAQAC/9oADAMBAAIQAxAAAAGmAqf/xAAYEAADAQEAAAAAAAAAAAAAAAABAhEAA//aAAgBAQABBQKjJr//xAAWEQEBAQAAAAAAAAAAAAAAAAABABH/2gAIAQMBAT8Bl//EABYRAQEBAAAAAAAAAAAAAAAAAAABEf/aAAgBAgEBPwGX/8QAGhAAAwEBAQEAAAAAAAAAAAAAAAERITFBUf/aAAgBAQAGPwKxk8dBv//EABoQAQADAQEBAAAAAAAAAAAAAAEAESExQWH/2gAIAQEAAT8hKSK4cJc0s1m1h//aAAwDAQACAAMAAAAQ8//EABYRAQEBAAAAAAAAAAAAAAAAAAARAf/aAAgBAwEBPxBz/8QAFhEBAQEAAAAAAAAAAAAAAAAAARAR/9oACAECAQE/EFf/xAAbEAEAAgIDAAAAAAAAAAAAAAABABEhMUFhcf/aAAgBAQABPxA4aQ3lDqVUV9LrY8nI9M1w2dJ//9k=', 'base64');
    const frameResp = await multipartRequest('POST', EMP_BASE, '/api/analysis/frame', {
      eventId: `evt_${Date.now()}`,
      triggerType: 'critical_rule',
      deviceId: state.deviceId,
      sessionId: state.sessionId || '',
      captureType: 'screen',
    }, {
      fieldName: 'image',
      filename: 'frame.jpg',
      contentType: 'image/jpeg',
      content: tinyJpg,
    }, { ...authHeader(state.empToken), 'X-Device-Id': state.deviceId });
    ok('EMP POST /api/analysis/frame', frameResp, [202,503], (body, status) => status === 202 ? body?.success === true : body?.geminiUnavailable === true || body?.success === false);

    ok('EMP POST /api/tracking/mood', await request('POST', EMP_BASE, '/api/tracking/mood', { employeeId: state.employeeId, sessionId: state.sessionId, moodSignal: { dominantEmotion: 'neutral', stressIndicator: 0.1, engagementLevel: 0.5, anomalyFlag: false, confidence: 0.9 }, timestamp: Date.now() }, authHeader(state.empToken)), [200], (body) => body?.success === true);
    ok('EMP POST /api/tracking/heartbeat', await request('POST', EMP_BASE, '/api/tracking/heartbeat', { sessionId: state.sessionId, status: 'active' }, authHeader(state.empToken)), [200], (body) => body?.success === true);
    ok('EMP POST /api/tracking/session/pause', await request('POST', EMP_BASE, '/api/tracking/session/pause', { sessionId: state.sessionId, reason: 'api test' }, authHeader(state.empToken)), [200], (body) => body?.success === true);
    ok('EMP POST /api/tracking/session/resume', await request('POST', EMP_BASE, '/api/tracking/session/resume', { sessionId: state.sessionId }, authHeader(state.empToken)), [200], (body) => body?.success === true);
    ok('EMP GET /api/tracking/screenshots/screen', await request('GET', EMP_BASE, '/api/tracking/screenshots/screen', null, authHeader(state.empToken)), [200], (body) => body?.success === true);
    ok('EMP POST /api/tracking/session/end', await request('POST', EMP_BASE, '/api/tracking/session/end', { sessionId: state.sessionId, reason: 'api test complete' }, authHeader(state.empToken)), [200], (body) => body?.success === true);
    skip('EMP POST /api/inngest', 'Inngest SDK endpoint — not a regular API');
  }

  if (!state.adminToken) {
    const reason = 'admin login failed — cannot test authenticated admin endpoints';
    ['/api/auth/verify','/api/employees','/api/monitoring/dashboard','/api/reports/threat-summary','/api/ai-assistant/chat'].forEach((route) => skip(`ADMIN authenticated ${route}`, reason));
  } else {
    ok('ADMIN GET /api/auth/verify', await request('GET', ADMIN_BASE, '/api/auth/verify', null, authHeader(state.adminToken)), [200], (body) => body?.success === true);
    ok('ADMIN GET /api/auth/profile', await request('GET', ADMIN_BASE, '/api/auth/profile', null, authHeader(state.adminToken)), [200], (body) => body?.success === true);
    ok('ADMIN PUT /api/auth/profile', await request('PUT', ADMIN_BASE, '/api/auth/profile', { username: 'codex-updated-' + Date.now(), managedDepartments: ['Development'] }, authHeader(state.adminToken)), [200], (body) => body?.success === true);
    ok('ADMIN GET /api/auth/system-stats', await request('GET', ADMIN_BASE, '/api/auth/system-stats', null, authHeader(state.adminToken)), [200], (body) => body?.success === true);
    ok('ADMIN GET /api/analytics/overview', await request('GET', ADMIN_BASE, '/api/analytics/overview', null, authHeader(state.adminToken)), [200]);
    ok('ADMIN GET /api/analytics/chart-data', await request('GET', ADMIN_BASE, '/api/analytics/chart-data', null, authHeader(state.adminToken)), [200]);
    ok('ADMIN GET /api/analytics/department-risk', await request('GET', ADMIN_BASE, '/api/analytics/department-risk', null, authHeader(state.adminToken)), [200]);
    ok('ADMIN GET /api/analytics/employee/:employeeId', await request('GET', ADMIN_BASE, `/api/analytics/employee/${encodeURIComponent(state.employeeId || 'EMP-2025-001')}`, null, authHeader(state.adminToken)), [200,404]);
    ok('ADMIN GET /api/employees', await request('GET', ADMIN_BASE, '/api/employees', null, authHeader(state.adminToken)), [200], (body) => body?.success === true);
    ok('ADMIN GET /api/employees/:employeeId', await request('GET', ADMIN_BASE, `/api/employees/${encodeURIComponent(state.employeeId || 'EMP-2025-001')}`, null, authHeader(state.adminToken)), [200,404]);
    ok('ADMIN GET /api/employees/:employeeId/tracking-data', await request('GET', ADMIN_BASE, `/api/employees/${encodeURIComponent(state.employeeId || 'EMP-2025-001')}/tracking-data`, null, authHeader(state.adminToken)), [200,404]);
    ok('ADMIN GET /api/employees/:employeeId/screenshots', await request('GET', ADMIN_BASE, `/api/employees/${encodeURIComponent(state.employeeId || 'EMP-2025-001')}/screenshots`, null, authHeader(state.adminToken)), [200,404]);
    ok('ADMIN GET /api/employees/:employeeId/sessions', await request('GET', ADMIN_BASE, `/api/employees/${encodeURIComponent(state.employeeId || 'EMP-2025-001')}/sessions`, null, authHeader(state.adminToken)), [200,404]);
    ok('ADMIN GET /api/employees/:employeeId/security-events', await request('GET', ADMIN_BASE, `/api/employees/${encodeURIComponent(state.employeeId || 'EMP-2025-001')}/security-events`, null, authHeader(state.adminToken)), [200,404]);
    ok('ADMIN GET /api/employees/:employeeId/alerts', await request('GET', ADMIN_BASE, `/api/employees/${encodeURIComponent(state.employeeId || 'EMP-2025-001')}/alerts`, null, authHeader(state.adminToken)), [200,404]);
    ok('ADMIN GET /api/monitoring/dashboard', await request('GET', ADMIN_BASE, '/api/monitoring/dashboard', null, authHeader(state.adminToken)), [200]);
    ok('ADMIN GET /api/monitoring/activity', await request('GET', ADMIN_BASE, '/api/monitoring/activity', null, authHeader(state.adminToken)), [200]);
    ok('ADMIN GET /api/monitoring/system-health', await request('GET', ADMIN_BASE, '/api/monitoring/system-health', null, authHeader(state.adminToken)), [200]);
    ok('ADMIN GET /api/monitoring/active-sessions', await request('GET', ADMIN_BASE, '/api/monitoring/active-sessions', null, authHeader(state.adminToken)), [200]);
    ok('ADMIN GET /api/monitoring/high-risk', await request('GET', ADMIN_BASE, '/api/monitoring/high-risk', null, authHeader(state.adminToken)), [200]);
    ok('ADMIN GET /api/monitoring/realtime-stats', await request('GET', ADMIN_BASE, '/api/monitoring/realtime-stats', null, authHeader(state.adminToken)), [200]);
    ok('ADMIN GET /api/monitoring/department-analytics', await request('GET', ADMIN_BASE, '/api/monitoring/department-analytics', null, authHeader(state.adminToken)), [200]);
    ok('ADMIN GET /api/reports/threat-summary', await request('GET', ADMIN_BASE, '/api/reports/threat-summary', null, authHeader(state.adminToken)), [200]);
    ok('ADMIN GET /api/reports/employee/:employeeId', await request('GET', ADMIN_BASE, `/api/reports/employee/${encodeURIComponent(state.employeeId || 'EMP-2025-001')}`, null, authHeader(state.adminToken)), [200,404]);
    ok('ADMIN GET /api/audit', await request('GET', ADMIN_BASE, '/api/audit', null, authHeader(state.adminToken)), [200,403]);
    ok('ADMIN GET /api/alerts', await request('GET', ADMIN_BASE, '/api/alerts', null, authHeader(state.adminToken)), [200]);
    ok('ADMIN GET /api/alerts/stats/overview', await request('GET', ADMIN_BASE, '/api/alerts/stats/overview', null, authHeader(state.adminToken)), [200]);
    ok('ADMIN GET /api/session-replay/session-summary/:employeeId/:sessionId', await request('GET', ADMIN_BASE, `/api/session-replay/session-summary/${encodeURIComponent(state.employeeId || 'EMP-2025-001')}/${encodeURIComponent(state.sessionId || 'test-session-123')}`, null, authHeader(state.adminToken)), [200,404,503], (body, status) => status !== 200 || body?.data || body?.success === false || body?.groqUnavailable === true);
    ok('ADMIN POST /api/ai-assistant/chat', await request('POST', ADMIN_BASE, '/api/ai-assistant/chat', { messages: [{ role: 'user', content: 'Hello, are you working?' }] }, authHeader(state.adminToken)), [200], (body) => !!(body?.message || body?.content || body?.reply));
    ok('ADMIN POST /api/admin/actions/lock/:employeeId', await request('POST', ADMIN_BASE, `/api/admin/actions/lock/${encodeURIComponent(state.employeeId || 'EMP-2025-001')}`, { reason: 'API validation', confirm: true }, authHeader(state.adminToken)), [200,503], (body, status) => status === 200 ? body?.success === true : body?.agentOffline === true);
    ok('ADMIN POST /api/admin/actions/shutdown/:employeeId', await request('POST', ADMIN_BASE, `/api/admin/actions/shutdown/${encodeURIComponent(state.employeeId || 'EMP-2025-001')}`, { reason: 'API validation', confirm: true }, authHeader(state.adminToken)), [200,503], (body, status) => status === 200 ? body?.success === true : body?.agentOffline === true);
    ok('ADMIN POST /api/admin/actions/alert/:employeeId', await request('POST', ADMIN_BASE, `/api/admin/actions/alert/${encodeURIComponent(state.employeeId || 'EMP-2025-001')}`, { message: 'This is a test alert from API validation' }, authHeader(state.adminToken)), [200,503], (body, status) => status === 200 ? body?.success === true : body?.agentOffline === true);
    ok('ADMIN GET /api/admin/actions/history/:employeeId', await request('GET', ADMIN_BASE, `/api/admin/actions/history/${encodeURIComponent(state.employeeId || 'EMP-2025-001')}`, null, authHeader(state.adminToken)), [200]);
  }

  const unauthTests = [
    ['EMP GET /api/employee/dashboard without token', EMP_BASE, '/api/employee/dashboard'],
    ['EMP POST /api/tracking/session/start without token', EMP_BASE, '/api/tracking/session/start'],
    ['EMP GET /api/consent/status without token', EMP_BASE, `/api/consent/status?deviceId=${encodeURIComponent(state.deviceId)}`],
    ['ADMIN GET /api/employees without token', ADMIN_BASE, '/api/employees'],
    ['ADMIN GET /api/monitoring/dashboard without token', ADMIN_BASE, '/api/monitoring/dashboard'],
    ['ADMIN POST /api/ai-assistant/chat without token', ADMIN_BASE, '/api/ai-assistant/chat'],
    ['ADMIN GET /api/session-replay/session-summary without token', ADMIN_BASE, `/api/session-replay/session-summary/${encodeURIComponent(state.employeeId || 'EMP-2025-001')}/${encodeURIComponent(state.sessionId || 'test-session-123')}`],
  ];
  for (const [name, base, path] of unauthTests) {
    let resp;
    if (path.includes('/chat')) {
      resp = await request('POST', base, path, { messages: [{ role: 'user', content: 'hi' }] });
    } else if (path.includes('/session/start')) {
      resp = await request('POST', base, path, { deviceId: state.deviceId });
    } else {
      resp = await request('GET', base, path);
    }
    ok(name, resp, [401,403], null);
  }

  console.log('\n' + '='.repeat(60));
  console.log(`RESULTS: ${passed} passed  ${failed} failed  ${skipped} skipped`);
  if (failures.length > 0) {
    console.log('\nFAILED ENDPOINTS:');
    failures.forEach((f) => console.log(`  - ${f.name}: ${f.status}`));
  }
  console.log('='.repeat(60));
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error('Fatal test runner error:', err?.message || err);
  process.exit(1);
});

