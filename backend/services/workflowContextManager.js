import WorkflowEvent from "../models/WorkflowEvent.js";

const sessionContextCache = new Map();

export async function getWorkflowContext(employeeId, sessionId) {
  const cacheKey = `${employeeId}:${sessionId}`;
  if (sessionContextCache.has(cacheKey)) {
    return sessionContextCache.get(cacheKey);
  }

  const recent = await WorkflowEvent.find({ employeeId, sessionId })
    .sort({ timestamp: -1 })
    .limit(10)
    .select("detectedWorkflow")
    .lean();

  const context = recent.map((item) => item.detectedWorkflow).reverse();
  sessionContextCache.set(cacheKey, context);
  return context;
}

export function appendWorkflowContext(employeeId, sessionId, workflow) {
  const cacheKey = `${employeeId}:${sessionId}`;
  const existing = sessionContextCache.get(cacheKey) || [];
  const updated = [...existing, workflow].slice(-15);
  sessionContextCache.set(cacheKey, updated);
}

export function clearSessionContext(employeeId, sessionId) {
  sessionContextCache.delete(`${employeeId}:${sessionId}`);
}
