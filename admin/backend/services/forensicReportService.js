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
  doc.fontSize(8).fillColor("#666").text(
    `Admin View ? Confidential | ${employeeName} | ${sessionId} | Page ${pageNo} of ${totalPages} | Generated: ${generatedAt}`,
    40,
    760,
    { align: "center", width: 520 },
  );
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

  doc.fontSize(22).fillColor("#111").text("ADMIN VIEW");
  doc.moveDown(0.5);
  doc.fontSize(18).text("CONFIDENTIAL FORENSIC INCIDENT REPORT");
  doc.moveDown(0.5);
  doc.fontSize(11).text(`Classification: ${classification}`);
  doc.text(`Employee: ${employee?.name || employeeId} (${employeeId})`);
  doc.text(`Role: ${employee?.position || "Unknown"} | Department: ${employee?.department || "Unknown"}`);
  doc.text(`Session ID: ${sessionId}`);
  doc.text(`Date: ${session?.startTime ? new Date(session.startTime).toLocaleString() : "Unknown"}`);
  doc.text(`Duration: ${session?.startTime && session?.endTime ? Math.round((new Date(session.endTime) - new Date(session.startTime)) / 60000) + " min" : "Active / unknown"}`);
  doc.text(`Report Generated: ${generatedAt}`);
  doc.text(`Reported By: ${reportedBy}`);
  doc.moveDown();
  doc.fontSize(10).text(`Tamper Evidence Hash: ${tamperHash}`);
  footer(doc, employee?.name || employeeId, sessionId, generatedAt, 1, totalPages);

  doc.addPage();
  doc.fontSize(18).text("Executive Summary");
  doc.moveDown();
  doc.fontSize(11).text(summaryBundle.summary, { align: "left" });
  doc.moveDown();
  doc.fontSize(13).text("ITS Score Summary");
  [["Opening Score", firstScore],["Peak Score", peakScore],["Final Score", finalScore],["Breach Threshold",0.70],["Breach Duration", itsScores.filter((s) => Number(s?.itsScoreFinal ?? s?.its_score ?? 0) >= 0.70).length + " intervals"]].forEach(([label, value]) => {
    doc.fontSize(10).text(`${label}: ${value}`);
  });
  footer(doc, employee?.name || employeeId, sessionId, generatedAt, 2, totalPages);

  doc.addPage();
  doc.fontSize(18).text("ITS Score Timeline");
  doc.moveDown();
  if (includeITSChart) {
    itsScores.slice(0, 24).forEach((item) => {
      const score = Number(item?.itsScoreFinal ?? item?.its_score ?? 0);
      const label = item?.timestamp ? new Date(item.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "--:--";
      doc.font("Courier").fontSize(10).text(`${label} ${scoreBar(score)}${score >= 0.70 ? ' ? BREACH' : ''}`);
    });
  }
  doc.moveDown();
  doc.font("Helvetica").fontSize(13).text("Peak Score Boost Breakdown");
  [["RF Base Score", Number(peakRecord?.itsScoreRaw ?? peakRecord?.its_score ?? 0)],["Phone Detection", `+${Number(peakRecord?.phoneBoost || 0).toFixed(2)}`],["Head Pose", `+${getHeadPoseBoostTotal(peakRecord).toFixed(2)}`],["Zero-Day Anomaly", `+${Number(peakRecord?.zeroDayBoost || 0).toFixed(2)}`],["DNA Mismatch", `+${Number(peakRecord?.dnaBoost || 0).toFixed(2)}`],["Browser Exfil", `+${Number(peakRecord?.browserExfilBoost || 0).toFixed(2)}`],["Collusion", `+${Number(peakRecord?.collusionBoost || 0).toFixed(2)}`],["FINAL SCORE", Number(peakRecord?.itsScoreFinal ?? peakRecord?.its_score ?? 0).toFixed(2)]].forEach(([label, value]) => {
    doc.fontSize(10).text(`${label}: ${value}`);
  });
  footer(doc, employee?.name || employeeId, sessionId, generatedAt, 3, totalPages);

  doc.addPage();
  doc.fontSize(18).text("Behavioral Evidence");
  doc.moveDown();
  doc.fontSize(12).text("Peak Moment Features");
  Object.entries(peakRecord?.features || {}).slice(0, 20).forEach(([key, value]) => {
    doc.fontSize(9).text(`${key}: ${value}`);
  });
  doc.moveDown();
  doc.fontSize(12).text("Phone Detection Logs");
  (phoneLogs || []).slice(0, 10).forEach((entry) => {
    doc.fontSize(9).text(`${new Date(entry.timestamp || entry.createdAt || Date.now()).toLocaleString()} ? ${entry.riskLabel || "unknown"} ? confidence ${Number(entry.confidenceScore || 0).toFixed(2)}`);
  });
  if (includeScreenLabels) {
    doc.moveDown();
    doc.fontSize(12).text("Screen Labels");
    evidenceArtifacts.slice(0, 10).forEach((artifact) => {
      const label = artifact?.safeSignals?.screenIntelligence?.category || artifact?.riskLabel || "SAFE";
      if (label !== "SAFE") {
        doc.fontSize(9).text(`${new Date(artifact.createdAt || Date.now()).toLocaleString()} ? ${label}`);
      }
    });
  }
  doc.moveDown();
  doc.fontSize(12).text(`Browser Exfiltration: ${(latestBrowser?.exfilRisk || 'CLEAR')} ? ${(latestBrowser?.detectedDomains || []).join(', ') || 'No suspicious domains'}`);
  footer(doc, employee?.name || employeeId, sessionId, generatedAt, 4, totalPages);

  let pageNo = 5;
  if (includeCollusionData && collusionAlerts.length) {
    doc.addPage();
    doc.fontSize(18).text("Collusion Analysis");
    doc.moveDown();
    collusionAlerts.slice(0, 10).forEach((alert) => {
      doc.fontSize(10).text(`${new Date(alert.timestamp || Date.now()).toLocaleString()} ? ${alert.dominantPattern} ? score ${Number(alert.groupCollusionScore || 0).toFixed(2)} ? ${(alert.employeeNames || []).join(', ')}`);
    });
    footer(doc, employee?.name || employeeId, sessionId, generatedAt, pageNo, totalPages);
    pageNo += 1;
  }

  doc.addPage();
  doc.fontSize(18).text("Audit Trail");
  doc.moveDown();
  auditTrail.slice(0, 30).forEach((entry) => {
    doc.fontSize(9).text(`${new Date(entry.timestamp || entry.createdAt || Date.now()).toLocaleString()} ? ${entry.action || entry.reason || 'audit_event'} ? ${JSON.stringify(entry.metadata || {}).slice(0, 120)}`);
  });
  doc.moveDown();
  doc.fontSize(11).text(`Guard Mode Events: ${guardModeEvents.length}`);
  footer(doc, employee?.name || employeeId, sessionId, generatedAt, pageNo, totalPages);
  pageNo += 1;

  doc.addPage();
  doc.fontSize(18).text("Recommended Actions");
  doc.moveDown();
  summaryBundle.recommendations.forEach((item, idx) => {
    doc.fontSize(10).text(`${idx + 1}. ${item}`);
  });
  doc.moveDown();
  [
    'HR interview scheduled',
    'IT forensic image taken',
    'Access credentials revoked',
    'Legal counsel notified',
    'GDPR incident log filed (if PII involved)',
    'ISO 27001 incident record created',
  ].forEach((item) => doc.fontSize(10).text(`? ${item}`));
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
