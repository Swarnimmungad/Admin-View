import mongoose from "mongoose";

export default function createBrowserExfilWorkflows(inngest) {
  return [
    inngest.createFunction(
      { id: "browser-exfil-alert", retries: 0 },
      { event: "admin/browser-exfil.detected" },
      async ({ event, step }) => {
        const data = event.data || {};
        const db = mongoose.connection.db;
        const managerEmail = await step.run("lookup-manager-email", async () => {
          const config = await db.collection("aiguardconfigs").findOne({}, { sort: { updatedAt: -1 } }).catch(() => null);
          return config?.managerEmail || process.env.IT_ADMIN_EMAIL || process.env.HR_EMAIL || null;
        });

        const emailResult = await step.run("email-browser-exfil", async () => {
          if (!managerEmail || !process.env.RESEND_API_KEY) {
            return { skipped: true, reason: "missing_email_config" };
          }
          const response = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: process.env.RESEND_FROM_EMAIL || "AdminView <onboarding@resend.dev>",
              to: [managerEmail],
              subject: `?? [Admin View] Active Data Upload Detected ? ${data.employeeName || data.employeeId}`,
              html: `<h1>Active Data Upload Detected</h1>
                <p><strong>Employee:</strong> ${data.employeeName || data.employeeId}</p>
                <p><strong>Session ID:</strong> ${data.sessionId || "unknown"}</p>
                <p><strong>Detected Domains:</strong> ${(data.detectedDomains || []).join(", ") || "Unknown"}</p>
                <p><strong>Upload Rate:</strong> ${Number(data.uploadRateKbps || 0).toFixed(1)} KB/s</p>
                <p><strong>Timestamp:</strong> ${data.timestamp || new Date().toISOString()}</p>`,
            }),
          });
          return { ok: response.ok, status: response.status };
        });

        await step.run("audit-browser-exfil", async () => {
          await db.collection("audittrail").insertOne({
            employeeId: data.employeeId,
            sessionId: data.sessionId || "",
            action: "browser_exfil_detected",
            workflowsFired: ["browser-exfil-alert"],
            metadata: {
              detectedDomains: data.detectedDomains || [],
              uploadRateKbps: Number(data.uploadRateKbps || 0),
            },
            timestamp: new Date(data.timestamp || Date.now()),
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        });

        return { emailResult };
      },
    ),
  ];
}
