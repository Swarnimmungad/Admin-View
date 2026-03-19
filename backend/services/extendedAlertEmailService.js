import { Resend } from "resend";
import { logger } from "../utils/logger.js";
import { resolveAdminEmail } from "../utils/resolveAdminEmail.js";
import { getBreachThreshold } from "../utils/breachThreshold.js";
const fromAddress =
  process.env.ALERTS_FROM_EMAIL || "Admin View <alerts@yourdomain.com>";

const resendApiKey = process.env.RESEND_API_KEY || "";
const resendClient = resendApiKey ? new Resend(resendApiKey) : null;

async function sendEmailSafe({ subject, html, event, metadata = {} }) {
  if (!resendClient) {
    logger.warn("extended_alert_email_skipped", {
      event,
      reason: "resend_not_configured",
    });
    return false;
  }

  try {
    const to = await resolveAdminEmail();
    await resendClient.emails.send({
      from: fromAddress,
      to,
      subject,
      html,
    });
    logger.info("extended_alert_email_sent", { event, to, ...metadata });
    return true;
  } catch (error) {
    logger.error("extended_alert_email_failed", {
      event,
      error: error?.message || "unknown",
      ...metadata,
    });
    return false;
  }
}

export async function sendForecastAlertEmail(data = {}) {
  const probability = Number(data?.probabilityOfBreach || 0);
  const threshold = getBreachThreshold();
  const subject = "Predictive Alert: Employee likely to breach ITS threshold";
  const html = `
    <div style="font-family:sans-serif;background:#0d0d1a;color:#fff;padding:24px;border-radius:8px">
      <h2 style="color:#f59e0b">Predictive Risk Alert</h2>
      <p>Employee <strong>${data?.employeeId || "unknown"}</strong> has an estimated
      <strong>${Math.round(probability * 100)}%</strong> chance of crossing threshold <strong>${threshold}</strong>.</p>
      <p>Trend: <strong>${data?.trendDirection || "unknown"}</strong>,
      ETA: <strong>${data?.estimatedTimeToBreachMinutes ?? "unknown"} minutes</strong></p>
    </div>
  `;

  return sendEmailSafe({
    subject,
    html,
    event: "forecast/breach.predicted",
    metadata: { employeeId: data?.employeeId },
  });
}

export async function sendClusterAlertEmail(data = {}) {
  const subject = "Anomaly Cluster Alert";
  const html = `
    <div style="font-family:sans-serif;background:#0d0d1a;color:#fff;padding:24px;border-radius:8px">
      <h2 style="color:#ef4444">Anomaly Cluster Detected</h2>
      <p>Type: <strong>${data?.clusterType || "unknown"}</strong></p>
      <p>Severity: <strong>${data?.severity || "medium"}</strong></p>
      <p>Affected employees: <strong>${(data?.employeeIds || []).join(", ") || "n/a"}</strong></p>
    </div>
  `;

  return sendEmailSafe({
    subject,
    html,
    event: "cluster/critical.detected",
    metadata: { employeeCount: Array.isArray(data?.employeeIds) ? data.employeeIds.length : 0 },
  });
}

export async function sendDriftAlertEmail(data = {}) {
  const subject = "Behavioral Drift Alert";
  const html = `
    <div style="font-family:sans-serif;background:#0d0d1a;color:#fff;padding:24px;border-radius:8px">
      <h2 style="color:#f97316">Behavioral Drift Detected</h2>
      <p>Employee: <strong>${data?.employeeId || "unknown"}</strong></p>
      <p>Shift: <strong>${data?.currentShift || "unknown"}</strong></p>
      <p>Current ITS: <strong>${Number(data?.currentItsScore || 0).toFixed(2)}</strong> vs
      Baseline: <strong>${Number(data?.shiftBaselineScore || 0).toFixed(2)}</strong></p>
    </div>
  `;

  return sendEmailSafe({
    subject,
    html,
    event: "drift/significant.detected",
    metadata: { employeeId: data?.employeeId },
  });
}

export async function sendMoodAnomalyEmail(data = {}) {
  const stress = Number(data?.moodSignal?.stressIndicator || 0);
  const subject = "Mood Anomaly Alert";
  const html = `
    <div style="font-family:sans-serif;background:#0d0d1a;color:#fff;padding:24px;border-radius:8px">
      <h2 style="color:#eab308">Mood Risk Signal</h2>
      <p>Employee: <strong>${data?.employeeId || "unknown"}</strong></p>
      <p>Session: <strong>${data?.sessionId || "unknown"}</strong></p>
      <p>Stress indicator: <strong>${stress.toFixed(2)}</strong></p>
      <p>Anomaly flag: <strong>${Boolean(data?.moodSignal?.anomalyFlag)}</strong></p>
    </div>
  `;

  return sendEmailSafe({
    subject,
    html,
    event: "mood/anomaly.detected",
    metadata: { employeeId: data?.employeeId },
  });
}
