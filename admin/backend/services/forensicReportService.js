import crypto from "crypto";
import Groq from "groq-sdk";
import mongoose from "mongoose";
import GeneratedReport from "../models/GeneratedReport.js";
import ITSScore from "../models/ITSScore.js";
import CollusionAlert from "../models/CollusionAlert.js";
import { markGroqSuccess } from "./providerHealth.js";

const groq = process.env.GROQ_API_KEY ? new Groq({ apiKey: process.env.GROQ_API_KEY }) : null;

function getHeadPoseBoostTotal(record = {}) {
  const value = record?.headPoseBoost;
  if (value && typeof value === "object") {
    return Number(value.total || 0);
  }
  return Number(value || 0);
}

function collectPdfBuffer(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}

function scoreBar(score) {
  const filled = Math.max(0, Math.min(10, Math.round(Number(score || 0) * 10)));
  return `${"#".repeat(filled)}${"-".repeat(10 - filled)} ${Number(score || 0).toFixed(2)}`;
}

function splitRecommendations(text) {
  return String(text || "")
    .split(/\n|\r/)
    .map((line) => line.replace(/^[-*\d.\s]+/, "").trim())
    .filter(Boolean)
    .slice(0, 5);
}

async function generateExecutiveSummary(context) {
  const peakScoreValue = Number(context?.peakScore || 0);
  const signalList = Array.isArray(context?.signals) ? context.signals : [];

  if (!groq) {
    return {
      summary: `Employee ${context.employee?.name || context.employeeId} reached a peak ITS score of ${peakScoreValue.toFixed(2)} during session ${context.sessionId}. Signals recorded included ${signalList.join(", ") || "no additive boosts"}. Review the timeline, evidence, and audit actions before escalating.`,
      recommendations: [
        "Review the peak-score timeline and confirm whether the pattern is sustained.",
        "Validate the employee session context with manager and HR.",
        "Inspect any browser exfiltration, phone, or collusion evidence attached.",
        "Preserve screenshots, audit trail, and session metadata for follow-up.",
        "Document next investigation steps in the incident record.",
      ],
    };
  }

  const completion = await groq.chat.completions.create({
    model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
    max_tokens: 1200,
    temperature: 0.2,
    messages: [
      {
        role: "user",
        content: `You are a forensic cybersecurity analyst writing an official incident report. Employee: ${context.employee?.name}, Role: ${context.employee?.position || "unknown"}. Session: ${context.sessionId}, Date: ${context.date}. ITS Score trajectory: started at ${context.firstScore}, peaked at ${context.peakScore} at ${context.peakTime}, ended at ${context.finalScore}. Significant signals detected: ${signalList.join(", ") || "none"}. Collusion with other employees: ${context.collusionText}. Behavioral DNA match: ${context.dnaSimilarity}. Browser exfiltration risk: ${context.browserExfilRisk}. Write a 6-sentence executive summary suitable for an HR director and legal team. Be factual and precise. Then list 5 specific recommended investigation actions.`,
      },
    ],
  });
  markGroqSuccess();

  const content = completion.choices?.[0]?.message?.content || "";
  const [summaryPart, recommendationsPart] = content.split(/recommended investigation actions[:\n]/i);
  return {
    summary: (summaryPart || content).trim(),
    recommendations: splitRecommendations(recommendationsPart || content),
  };
}

function footer(doc, employeeName, sessionId, generatedAt, pageNo, totalPages) {
  doc.fontSize(8).fillColor("#667085").text(
    `Admin View | Confidential | ${employeeName} | ${sessionId} | Page ${pageNo} of ${totalPages} | Generated: ${generatedAt}`,
    40,
    760,
    { align: "center", width: 520 },
  );
}

const PDF_COLORS = {
  ink: "#101828",
  muted: "#667085",
  line: "#D0D5DD",
  panel: "#F8FAFC",
  panelStrong: "#EEF2FF",
  accent: "#0F766E",
  accentSoft: "#CCFBF1",
  critical: "#B42318",
  high: "#EA580C",
  normal: "#15803D",
  warn: "#B54708",
};

function scoreColor(score) {
  const value = Number(score || 0);
  if (value >= 0.7) return PDF_COLORS.critical;
  if (value >= 0.45) return PDF_COLORS.high;
  return PDF_COLORS.normal;
}

function divider(doc, y = doc.y) {
  doc
    .save()
    .moveTo(40, y)
    .lineTo(555, y)
    .lineWidth(1)
    .strokeColor(PDF_COLORS.line)
    .stroke()
    .restore();
}

function drawSectionHeader(doc, eyebrow, title, subtitle = "") {
  doc
    .save()
    .roundedRect(40, 34, 515, 86, 14)
    .fillAndStroke(PDF_COLORS.panelStrong, "#DDE3F8")
    .restore();
  doc.font("Helvetica-Bold").fontSize(10).fillColor(PDF_COLORS.accent).text(eyebrow, 56, 48);
  doc.font("Helvetica-Bold").fontSize(22).fillColor(PDF_COLORS.ink).text(title, 56, 64);
  if (subtitle) {
    doc.font("Helvetica").fontSize(10).fillColor(PDF_COLORS.muted).text(subtitle, 56, 92, {
      width: 450,
    });
  }
  doc.y = 140;
}

function drawInfoCard(doc, x, y, w, h, label, value, tone = "default") {
  const bg = tone === "accent" ? PDF_COLORS.accentSoft : PDF_COLORS.panel;
  const border = tone === "accent" ? "#99F6E4" : PDF_COLORS.line;
  doc.save().roundedRect(x, y, w, h, 12).fillAndStroke(bg, border).restore();
  doc.font("Helvetica-Bold").fontSize(9).fillColor(PDF_COLORS.muted).text(label.toUpperCase(), x + 14, y + 12);
  doc.font("Helvetica-Bold").fontSize(14).fillColor(PDF_COLORS.ink).text(String(value ?? "—"), x + 14, y + 30, {
    width: w - 28,
  });
}

function drawKeyValueTable(doc, x, y, width, rows, opts = {}) {
  const rowHeight = opts.rowHeight || 24;
  const valueAlign = opts.valueAlign || "right";
  rows.forEach(([label, value], index) => {
    const rowY = y + index * rowHeight;
    if (index % 2 === 0) {
      doc.save().roundedRect(x, rowY, width, rowHeight - 2, 6).fill("#F8FAFC").restore();
    }
    doc.font("Helvetica").fontSize(10).fillColor(PDF_COLORS.muted).text(label, x + 10, rowY + 7, {
      width: width * 0.58,
    });
    doc.font("Helvetica-Bold").fontSize(10).fillColor(PDF_COLORS.ink).text(String(value ?? "—"), x + width * 0.6, rowY + 7, {
      width: width * 0.35,
      align: valueAlign,
    });
  });
}

function drawAsciiTimeline(doc, items = []) {
  let y = doc.y;
  items.slice(0, 24).forEach((item, index) => {
    const score = Number(item?.itsScoreFinal ?? item?.its_score ?? 0);
    const label = item?.timestamp
      ? new Date(item.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : "--:--";
    const filled = Math.max(1, Math.round(score * 10));
    const barWidth = 180;
    const fillWidth = Math.max(6, Math.min(barWidth, score * barWidth));
    const lineY = y + index * 18;

    doc.font("Courier").fontSize(10).fillColor(PDF_COLORS.muted).text(label, 52, lineY + 3);
    doc.save().roundedRect(106, lineY + 4, barWidth, 10, 5).fill("#E5E7EB").restore();
    doc.save().roundedRect(106, lineY + 4, fillWidth, 10, 5).fill(scoreColor(score)).restore();
    doc.font("Helvetica-Bold").fontSize(10).fillColor(scoreColor(score)).text(score.toFixed(2), 300, lineY + 2, {
      width: 42,
      align: "right",
    });
    if (score >= 0.7) {
      doc.font("Helvetica-Bold").fontSize(9).fillColor(PDF_COLORS.critical).text("BREACH", 350, lineY + 3);
    }
  });
  doc.y = y + Math.min(items.length, 24) * 18 + 8;
}

function drawBulletList(doc, items = [], color = PDF_COLORS.ink) {
  items.forEach((item) => {
    doc.font("Helvetica-Bold").fontSize(11).fillColor(color).text("•", 48, doc.y + 1);
    doc.font("Helvetica").fontSize(10).fillColor(PDF_COLORS.ink).text(item, 64, doc.y - 1, {
      width: 470,
    });
    doc.moveDown(0.35);
  });
}

export async function generateForensicReport(employeeId, sessionId, options = {}) {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Database unavailable");

  const includeITSChart = options.includeITSChart !== false;
  const includeCollusionData = options.includeCollusionData !== false;
  const includeScreenLabels = options.includeScreenLabels !== false;
  const classification = options.classification || "CONFIDENTIAL";
  const reportedBy = options.reportedBy || "Admin";

  const [employee, session, itsScores, phoneLogs, collusionAlerts, auditTrail, guardModeEvents, evidenceArtifacts] = await Promise.all([
    db.collection("employees").findOne({ employeeId }),
    db.collection("sessions").findOne({ sessionId, employeeId }),
    ITSScore.find({ employeeId, sessionId }).sort({ timestamp: 1 }).lean(),
    db.collection("phoneDetectionLogs").find({ employeeId, sessionId }).sort({ timestamp: 1 }).toArray().catch(() => []),
    includeCollusionData ? CollusionAlert.find({ employeeIds: employeeId }).sort({ timestamp: -1 }).lean() : [],
    db.collection("audittrail").find({ $or: [{ employeeId }, { sessionId }] }).sort({ timestamp: 1 }).toArray().catch(() => []),
    db.collection("guardmodeevents").find({ employeeId }).sort({ timestamp: -1 }).limit(20).toArray().catch(() => []),
    includeScreenLabels ? db.collection("evidenceartifacts").find({ userId: employeeId, sessionId }).sort({ createdAt: -1 }).limit(20).toArray().catch(() => []) : [],
  ]);

  const firstScore = Number(itsScores?.[0]?.itsScoreFinal ?? itsScores?.[0]?.its_score ?? 0);
  const lastRecord = itsScores?.[itsScores.length - 1] || {};
  const finalScore = Number(lastRecord?.itsScoreFinal ?? lastRecord?.its_score ?? 0);
  const peakRecord = itsScores.reduce((best, item) => {
    const value = Number(item?.itsScoreFinal ?? item?.its_score ?? 0);
    const bestValue = Number(best?.itsScoreFinal ?? best?.its_score ?? 0);
    return value > bestValue ? item : best;
  }, itsScores?.[0] || {});
  const peakScore = Number(peakRecord?.itsScoreFinal ?? peakRecord?.its_score ?? 0);
  const peakTime = peakRecord?.timestamp ? new Date(peakRecord.timestamp).toISOString() : "n/a";
  const latestDna = lastRecord?.dnaResult || {};
  const latestBrowser = lastRecord?.browserExfilData || {};
  const signals = [
    Number(peakRecord?.phoneBoost || 0) > 0 ? `Phone +${Number(peakRecord.phoneBoost).toFixed(2)}` : null,
    getHeadPoseBoostTotal(peakRecord) > 0 ? `Head Pose +${getHeadPoseBoostTotal(peakRecord).toFixed(2)}` : null,
    Number(peakRecord?.zeroDayBoost || 0) > 0 ? `Zero-Day +${Number(peakRecord.zeroDayBoost).toFixed(2)}` : null,
    Number(peakRecord?.dnaBoost || 0) > 0 ? `DNA +${Number(peakRecord.dnaBoost).toFixed(2)}` : null,
    Number(peakRecord?.browserExfilBoost || 0) > 0 ? `Browser Exfil +${Number(peakRecord.browserExfilBoost).toFixed(2)}` : null,
    Number(peakRecord?.collusionBoost || 0) > 0 ? `Collusion +${Number(peakRecord.collusionBoost).toFixed(2)}` : null,
  ].filter(Boolean);

  const summaryBundle = await generateExecutiveSummary({
    employee,
    employeeId,
    sessionId,
    date: session?.startTime ? new Date(session.startTime).toISOString() : new Date().toISOString(),
    firstScore: firstScore.toFixed(2),
    peakScore: peakScore.toFixed(2),
    peakTime,
    finalScore: finalScore.toFixed(2),
    signals,
    collusionText: collusionAlerts?.length ? collusionAlerts.map((a) => (a.employeeNames || []).join(", ")).join(" | ") : "no",
    dnaSimilarity: Number(latestDna?.similarityScore || 1).toFixed(2),
    browserExfilRisk: latestBrowser?.exfilRisk || "CLEAR",
  });

  const generatedAt = new Date().toISOString();
  const totalPages = includeCollusionData && collusionAlerts.length ? 7 : 6;
  const { default: PDFDocument } = await import("pdfkit").catch(() => ({ default: null }));
  if (!PDFDocument) {
    throw new Error("pdfkit is not installed in admin/backend. Run: npm --prefix admin/backend install");
  }
  const doc = new PDFDocument({ margin: 40, size: "A4" });
  doc.font("Helvetica");

  const tamperHash = auditTrail.find((item) => item?.sha256Hash)?.sha256Hash || crypto.createHash("sha256").update(JSON.stringify({ employeeId, sessionId, generatedAt })).digest("hex");
  const sessionDateLabel = session?.startTime
    ? new Date(session.startTime).toLocaleString()
    : "Unknown";
  const sessionDurationLabel =
    session?.startTime && session?.endTime
      ? `${Math.round((new Date(session.endTime) - new Date(session.startTime)) / 60000)} min`
      : "Active / unknown";
  const breachIntervals = itsScores.filter(
    (s) => Number(s?.itsScoreFinal ?? s?.its_score ?? 0) >= 0.7
  ).length;
  const screenLabels = evidenceArtifacts
    .slice(0, 10)
    .map((artifact) => ({
      at: new Date(artifact.createdAt || Date.now()).toLocaleString(),
      label:
        artifact?.safeSignals?.screenIntelligence?.category ||
        artifact?.riskLabel ||
        "SAFE",
    }))
    .filter((item) => item.label !== "SAFE");

  drawSectionHeader(
    doc,
    "ADMIN VIEW",
    "Confidential Forensic Incident Report",
    "Structured insider-threat evidence package for HR, legal, and incident response review."
  );
  drawInfoCard(doc, 40, 150, 248, 74, "Employee", `${employee?.name || employeeId}\n${employeeId}`, "accent");
  drawInfoCard(doc, 307, 150, 248, 74, "Classification", classification);
  drawInfoCard(doc, 40, 236, 248, 74, "Role / Department", `${employee?.position || "Unknown"}\n${employee?.department || "Unknown"}`);
  drawInfoCard(doc, 307, 236, 248, 74, "Session Window", `${sessionDateLabel}\n${sessionDurationLabel}`);
  drawInfoCard(doc, 40, 322, 248, 74, "Reported By", reportedBy);
  drawInfoCard(doc, 307, 322, 248, 74, "Generated At", new Date(generatedAt).toLocaleString());
  doc.save().roundedRect(40, 414, 515, 94, 12).fillAndStroke(PDF_COLORS.panel, PDF_COLORS.line).restore();
  doc.font("Helvetica-Bold").fontSize(10).fillColor(PDF_COLORS.muted).text("TAMPER EVIDENCE HASH", 56, 430);
  doc.font("Courier").fontSize(9).fillColor(PDF_COLORS.ink).text(tamperHash, 56, 452, { width: 485 });
  footer(doc, employee?.name || employeeId, sessionId, generatedAt, 1, totalPages);

  doc.addPage();
  drawSectionHeader(
    doc,
    "PAGE 2",
    "Executive Summary",
    "Narrative briefing and risk posture snapshot."
  );
  doc.save().roundedRect(40, 150, 515, 160, 14).fillAndStroke("#FFFFFF", PDF_COLORS.line).restore();
  doc.font("Helvetica").fontSize(11).fillColor(PDF_COLORS.ink).text(summaryBundle.summary, 56, 170, {
    width: 485,
    lineGap: 4,
  });
  drawInfoCard(doc, 40, 332, 118, 70, "Opening Score", firstScore.toFixed(2));
  drawInfoCard(doc, 172, 332, 118, 70, "Peak Score", peakScore.toFixed(2));
  drawInfoCard(doc, 304, 332, 118, 70, "Final Score", finalScore.toFixed(2));
  drawInfoCard(doc, 436, 332, 119, 70, "Breach Window", `${breachIntervals} intervals`);
  doc.font("Helvetica-Bold").fontSize(12).fillColor(PDF_COLORS.ink).text("Score Summary", 40, 430);
  drawKeyValueTable(doc, 40, 448, 515, [
    ["Opening Score", firstScore.toFixed(4)],
    ["Peak Score", peakScore.toFixed(4)],
    ["Final Score", finalScore.toFixed(4)],
    ["Breach Threshold", "0.70"],
    ["Peak Time", peakTime === "n/a" ? "Unknown" : peakTime],
  ]);
  footer(doc, employee?.name || employeeId, sessionId, generatedAt, 2, totalPages);

  doc.addPage();
  drawSectionHeader(
    doc,
    "PAGE 3",
    "ITS Score Timeline",
    "Observed score progression and additive boost structure at the peak moment."
  );
  doc.font("Helvetica-Bold").fontSize(12).fillColor(PDF_COLORS.ink).text("Timeline", 40, 152);
  doc.save().roundedRect(40, 172, 515, 300, 14).fillAndStroke("#FFFFFF", PDF_COLORS.line).restore();
  doc.y = 190;
  if (includeITSChart && itsScores.length) {
    drawAsciiTimeline(doc, itsScores);
  } else {
    doc.font("Helvetica").fontSize(11).fillColor(PDF_COLORS.muted).text("No timeline data available for this session.", 56, 214);
    doc.y = 250;
  }
  doc.font("Helvetica-Bold").fontSize(12).fillColor(PDF_COLORS.ink).text("Peak Score Boost Breakdown", 40, 492);
  drawKeyValueTable(doc, 40, 512, 515, [
    ["RF Base Score", Number(peakRecord?.itsScoreRaw ?? peakRecord?.its_score ?? 0).toFixed(2)],
    ["Phone Detection", `+${Number(peakRecord?.phoneBoost || 0).toFixed(2)}`],
    ["Head Pose", `+${getHeadPoseBoostTotal(peakRecord).toFixed(2)}`],
    ["Zero-Day Anomaly", `+${Number(peakRecord?.zeroDayBoost || 0).toFixed(2)}`],
    ["DNA Mismatch", `+${Number(peakRecord?.dnaBoost || 0).toFixed(2)}`],
    ["Browser Exfil", `+${Number(peakRecord?.browserExfilBoost || 0).toFixed(2)}`],
    ["Collusion", `+${Number(peakRecord?.collusionBoost || 0).toFixed(2)}`],
    ["Final Score", Number(peakRecord?.itsScoreFinal ?? peakRecord?.its_score ?? 0).toFixed(2)],
  ]);
  footer(doc, employee?.name || employeeId, sessionId, generatedAt, 3, totalPages);

  doc.addPage();
  drawSectionHeader(
    doc,
    "PAGE 4",
    "Behavioral Evidence",
    "Captured indicators at the peak score moment across behavior, phone, screen, and browser channels."
  );
  doc.font("Helvetica-Bold").fontSize(12).fillColor(PDF_COLORS.ink).text("Peak Moment Features", 40, 150);
  drawKeyValueTable(
    doc,
    40,
    170,
    250,
    Object.entries(peakRecord?.features || {})
      .slice(0, 10)
      .map(([key, value]) => [key.replace(/_/g, " "), value])
  );
  doc.font("Helvetica-Bold").fontSize(12).fillColor(PDF_COLORS.ink).text("Phone Detection Logs", 305, 150);
  const phoneRows = (phoneLogs || []).slice(0, 8).map((entry) => [
    new Date(entry.timestamp || entry.createdAt || Date.now()).toLocaleTimeString(),
    `${entry.riskLabel || "unknown"} | conf ${Number(entry.confidenceScore || 0).toFixed(2)}`,
  ]);
  drawKeyValueTable(doc, 305, 170, 250, phoneRows.length ? phoneRows : [["Status", "No phone events recorded"]]);
  doc.font("Helvetica-Bold").fontSize(12).fillColor(PDF_COLORS.ink).text("Screen Labels", 40, 450);
  drawKeyValueTable(
    doc,
    40,
    470,
    250,
    screenLabels.length
      ? screenLabels.map((item) => [item.at, item.label])
      : [["Status", "No non-safe screen labels recorded"]]
  );
  doc.font("Helvetica-Bold").fontSize(12).fillColor(PDF_COLORS.ink).text("Browser Exfiltration", 305, 450);
  drawKeyValueTable(doc, 305, 470, 250, [
    ["Risk", latestBrowser?.exfilRisk || "CLEAR"],
    ["Domains", (latestBrowser?.detectedDomains || []).join(", ") || "No suspicious domains"],
  ]);
  footer(doc, employee?.name || employeeId, sessionId, generatedAt, 4, totalPages);

  let pageNo = 5;
  if (includeCollusionData && collusionAlerts.length) {
    doc.addPage();
    drawSectionHeader(
      doc,
      "PAGE 5",
      "Collusion Analysis",
      "Correlated activity groups and dominant multi-employee threat patterns."
    );
    const collusionRows = collusionAlerts.slice(0, 10).map((alert) => [
      new Date(alert.timestamp || Date.now()).toLocaleString(),
      `${alert.dominantPattern || "pattern"} | score ${Number(alert.groupCollusionScore || 0).toFixed(2)} | ${(alert.employeeNames || []).join(", ")}`,
    ]);
    drawKeyValueTable(doc, 40, 150, 515, collusionRows.length ? collusionRows : [["Status", "No collusion alerts for this session range"]], { rowHeight: 30 });
    footer(doc, employee?.name || employeeId, sessionId, generatedAt, pageNo, totalPages);
    pageNo += 1;
  }

  doc.addPage();
  drawSectionHeader(
    doc,
    `PAGE ${pageNo}`,
    "Audit Trail",
    "Administrative actions, workflow triggers, and guard-mode context captured during the incident window."
  );
  drawKeyValueTable(
    doc,
    40,
    150,
    515,
    auditTrail.slice(0, 18).map((entry) => [
      new Date(entry.timestamp || entry.createdAt || Date.now()).toLocaleString(),
      `${entry.action || entry.reason || "audit_event"} | ${JSON.stringify(entry.metadata || {}).slice(0, 90)}`,
    ]),
    { rowHeight: 30 }
  );
  doc.font("Helvetica-Bold").fontSize(11).fillColor(PDF_COLORS.ink).text(`Guard Mode Events Recorded: ${guardModeEvents.length}`, 40, 700);
  footer(doc, employee?.name || employeeId, sessionId, generatedAt, pageNo, totalPages);
  pageNo += 1;

  doc.addPage();
  drawSectionHeader(
    doc,
    `PAGE ${pageNo}`,
    "Recommended Actions",
    "Immediate investigation actions plus standard compliance follow-through."
  );
  doc.font("Helvetica-Bold").fontSize(12).fillColor(PDF_COLORS.ink).text("Investigation Actions", 40, 150);
  drawBulletList(doc, summaryBundle.recommendations, PDF_COLORS.accent);
  doc.moveDown(1);
  divider(doc, doc.y);
  doc.moveDown(1);
  doc.font("Helvetica-Bold").fontSize(12).fillColor(PDF_COLORS.ink).text("Compliance Checklist", 40, doc.y);
  doc.moveDown(0.8);
  drawBulletList(doc, [
    "HR interview scheduled",
    "IT forensic image taken",
    "Access credentials revoked",
    "Legal counsel notified",
    "GDPR incident log filed (if PII involved)",
    "ISO 27001 incident record created",
  ]);
  footer(doc, employee?.name || employeeId, sessionId, generatedAt, pageNo, totalPages);

  const buffer = await collectPdfBuffer(doc);
  await GeneratedReport.create({
    reportId: crypto.randomUUID(),
    employeeId,
    employeeName: employee?.name || employeeId,
    sessionId,
    generatedAt: new Date(generatedAt),
    generatedBy: reportedBy,
    fileSizeKb: Number((buffer.length / 1024).toFixed(2)),
    classification,
    options: { includeITSChart, includeCollusionData, includeScreenLabels },
  });
  return { buffer, employeeName: employee?.name || employeeId, generatedAt };
}
