import { FormEvent, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { apiClient } from "@/services/apiClient";
import { EmptyState, PageHeader, Panel } from "@/ui/AdminUi";

export default function CaseDetail() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const [reasonCode, setReasonCode] = useState("investigation");
  const [reasonText, setReasonText] = useState("");
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null);
  const [imageData, setImageData] = useState<string>("");

  const detail = useQuery({
    queryKey: ["case", id],
    queryFn: () => apiClient.caseDetail(id),
    enabled: !!id,
  });

  const actionMutation = useMutation({
    mutationFn: (payload: { action: string; reason?: string; outcome?: string }) => apiClient.caseAction(id, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["case", id] });
      await queryClient.invalidateQueries({ queryKey: ["cases"] });
    },
  });

  const evidenceMutation = useMutation({
    mutationFn: (artifactId: string) => apiClient.evidenceAccess(artifactId, reasonCode, reasonText),
    onSuccess: (payload) => {
      setImageData(payload.data);
    },
  });

  const caseData = detail.data?.case;
  const reasons = useMemo(() => caseData?.reasons || [], [caseData?.reasons]);

  const requestEvidence = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedArtifactId) return;
    evidenceMutation.mutate(selectedArtifactId);
  };

  return (
    <div>
      <PageHeader
        title={`Case ${id}`}
        subtitle="Timeline, explanations, and evidence"
        actions={<Link to="/app/cases" className="rounded-md border border-slate-700 px-3 py-2 text-xs text-slate-200">Back</Link>}
      />

      {!caseData ? (
        <EmptyState message="Case details are not available." />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Panel className="p-4 lg:col-span-2">
              <h2 className="mb-2 text-sm font-medium text-slate-200">Case Timeline</h2>
              {detail.data?.events?.length ? (
                <ol className="space-y-2 text-sm">
                  {detail.data.events.map((event) => (
                    <li key={event.event_id} className="rounded-lg border border-slate-800 p-3 text-slate-200">
                      <div className="text-xs text-slate-400">{new Date(event.ts).toLocaleString()}</div>
                      <div className="font-medium">{event.event_type}</div>
                      <div className="text-xs text-slate-400">{event.app_name || event.window_title || "Unknown app"}</div>
                    </li>
                  ))}
                </ol>
              ) : (
                <EmptyState message="No timeline events." />
              )}
            </Panel>

            <Panel className="p-4">
              <h2 className="mb-2 text-sm font-medium text-slate-200">Actions</h2>
              <div className="space-y-2">
                <button
                  className="w-full rounded-md border border-slate-700 px-3 py-2 text-sm text-slate-100"
                  onClick={() => actionMutation.mutate({ action: "acknowledge", reason: "Reviewed by analyst" })}
                >
                  Acknowledge
                </button>
                <button
                  className="w-full rounded-md border border-orange-500/50 bg-orange-500/10 px-3 py-2 text-sm text-orange-200"
                  onClick={() => actionMutation.mutate({ action: "escalate", reason: "Escalating for deeper review" })}
                >
                  Escalate
                </button>
                <button
                  className="w-full rounded-md border border-emerald-500/50 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-200"
                  onClick={() => actionMutation.mutate({ action: "close", reason: "Reviewed", outcome: "confirmed_benign" })}
                >
                  Close as benign
                </button>
              </div>

              <h3 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-slate-400">Top reasons</h3>
              {reasons.length ? (
                <ul className="space-y-1 text-sm text-slate-200">
                  {reasons.slice(0, 5).map((r) => (
                    <li key={r} className="rounded bg-slate-900/40 px-2 py-1">{r}</li>
                  ))}
                </ul>
              ) : (
                <div className="text-sm text-slate-400">No reasons available</div>
              )}
            </Panel>
          </div>

          <Panel className="mt-4 p-4">
            <h2 className="mb-3 text-sm font-medium text-slate-200">Evidence Access (reason required)</h2>

            {!detail.data?.evidence?.length ? (
              <EmptyState message="No evidence attached." />
            ) : (
              <>
                <div className="mb-3 flex flex-wrap gap-2">
                  {detail.data.evidence.map((ev) => (
                    <button
                      key={ev.artifactId}
                      onClick={() => {
                        setSelectedArtifactId(ev.artifactId);
                        setImageData("");
                      }}
                      className={`rounded-md border px-2 py-1 text-xs ${
                        selectedArtifactId === ev.artifactId
                          ? "border-blue-400/60 bg-blue-500/15 text-blue-100"
                          : "border-slate-700 text-slate-200"
                      }`}
                    >
                      {ev.artifactId}
                    </button>
                  ))}
                </div>

                <form onSubmit={requestEvidence} className="grid gap-2 md:grid-cols-3">
                  <select
                    value={reasonCode}
                    onChange={(e) => setReasonCode(e.target.value)}
                    className="rounded-md border border-slate-700 bg-slate-900/40 px-3 py-2 text-sm text-slate-100"
                  >
                    <option value="investigation">investigation</option>
                    <option value="compliance">compliance</option>
                    <option value="escalation">escalation</option>
                  </select>
                  <input
                    value={reasonText}
                    onChange={(e) => setReasonText(e.target.value)}
                    placeholder="Reason for access"
                    className="rounded-md border border-slate-700 bg-slate-900/40 px-3 py-2 text-sm text-slate-100"
                    required
                  />
                  <button
                    type="submit"
                    disabled={!selectedArtifactId || evidenceMutation.isPending}
                    className="rounded-md bg-blue-600 px-3 py-2 text-sm text-white disabled:opacity-60"
                  >
                    {evidenceMutation.isPending ? "Requesting..." : "Request access"}
                  </button>
                </form>

                {imageData ? (
                  <div className="mt-4 overflow-hidden rounded-lg border border-slate-700 bg-slate-950/40 p-2">
                    <img src={`data:image/webp;base64,${imageData}`} alt="redacted evidence" className="w-full rounded" />
                  </div>
                ) : null}
              </>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
