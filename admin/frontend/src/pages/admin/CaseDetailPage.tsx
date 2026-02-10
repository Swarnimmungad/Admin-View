import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminApi } from "@/services/adminApi";
import { DataTable } from "@shared/ui/components/DataTable";
import { GlassCard } from "@shared/ui/components/GlassCard";

export default function CaseDetailPage() {
  const { id } = useParams();
  const caseId = id || "";
  const qc = useQueryClient();
  const [artifact, setArtifact] = useState<{ mimeType: string; data: string; keywords: Array<{ word: string; count: number }> } | null>(null);
  const [reasonCode, setReasonCode] = useState("investigation");
  const [reasonText, setReasonText] = useState("");

  const detail = useQuery({ queryKey: ["case", caseId], queryFn: () => adminApi.caseDetail(caseId), enabled: !!caseId });

  const action = useMutation({
    mutationFn: (payload: { action: string }) => adminApi.caseAction(caseId, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["case", caseId] }),
  });

  const evidenceRows = useMemo(
    () => (detail.data?.evidence || []).map((e: any, idx: number) => ({ id: idx, ...e })),
    [detail.data?.evidence]
  );

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <GlassCard>
        <h2 style={{ marginTop: 0 }}>Case {caseId}</h2>
        <p style={{ color: "var(--muted)" }}>Status: {detail.data?.case?.status || "-"}</p>
        <div style={{ display: "flex", gap: 10 }}>
          <button className="btn-primary" onClick={() => action.mutate({ action: "acknowledge" })}>Acknowledge</button>
          <button className="btn-primary" onClick={() => action.mutate({ action: "escalate" })}>Escalate</button>
          <button className="btn-primary" onClick={() => action.mutate({ action: "close" })}>Close</button>
        </div>
      </GlassCard>

      <DataTable
        rows={(detail.data?.events || []).map((e: any, idx: number) => ({ id: idx, ...e }))}
        columns={[
          { key: "time", header: "Time", render: (r) => new Date(r.ts).toLocaleString() },
          { key: "type", header: "Type", render: (r) => r.event_type },
          { key: "severity", header: "Severity", render: (r) => r.severity },
          { key: "window", header: "Window", render: (r) => r.window_title || "-" },
        ]}
        emptyText="No event timeline"
      />

      <GlassCard>
        <h3 style={{ marginTop: 0 }}>Evidence Access</h3>
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "1fr 2fr auto" }}>
          <input className="input-glass" value={reasonCode} onChange={(e) => setReasonCode(e.target.value)} placeholder="Reason Code" />
          <input className="input-glass" value={reasonText} onChange={(e) => setReasonText(e.target.value)} placeholder="Reason for access" />
          <button
            className="btn-primary"
            onClick={async () => {
              const first = evidenceRows[0];
              if (!first?.artifactId) return;
              const res = await adminApi.evidenceAccess(first.artifactId, reasonCode, reasonText || "Investigation");
              setArtifact({
                mimeType: res.artifact.mimeType,
                data: res.data,
                keywords: res.artifact.ocr?.keywords || [],
              });
            }}
          >
            View First
          </button>
        </div>

        {artifact ? (
          <div style={{ marginTop: 12 }}>
            <img
              alt="Redacted evidence"
              src={`data:${artifact.mimeType};base64,${artifact.data}`}
              style={{ maxWidth: "100%", borderRadius: 14, border: "1px solid var(--border)" }}
            />
            <div style={{ marginTop: 8, display: "flex", gap: 8, flexWrap: "wrap" }}>
              {artifact.keywords.map((k, idx) => (
                <span key={`${k.word}-${idx}`} className="pill">{k.word} ({k.count})</span>
              ))}
            </div>
          </div>
        ) : null}
      </GlassCard>

      <DataTable
        rows={evidenceRows}
        columns={[
          { key: "artifactId", header: "Artifact", render: (r) => r.artifactId },
          { key: "redacted", header: "Redacted", render: (r) => (r.redacted ? "Yes" : "No") },
          { key: "size", header: "Size", render: (r) => `${Math.round((r.sizeBytes || 0) / 1024)} KB` },
        ]}
      />
    </div>
  );
}
