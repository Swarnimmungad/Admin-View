import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiClient } from "@/services/apiClient";
import { EmptyState, PageHeader, Panel } from "@/ui/AdminUi";

export default function Settings() {
  const [draft, setDraft] = useState<string>("");

  const configQuery = useQuery({
    queryKey: ["config"],
    queryFn: () => apiClient.config(),
  });

  const updateMutation = useMutation({
    mutationFn: (config: Record<string, unknown>) => apiClient.updateConfig(config),
  });

  const config = configQuery.data?.config;

  const save = () => {
    try {
      const parsed = JSON.parse(draft);
      updateMutation.mutate(parsed);
    } catch {
      alert("Invalid JSON");
    }
  };

  return (
    <div>
      <PageHeader title="Settings" subtitle="Configuration categories from backend config service" />

      <Panel className="p-4">
        {config ? (
          <>
            <div className="mb-2 text-sm text-slate-300">Live config snapshot</div>
            <pre className="max-h-56 overflow-auto rounded border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
              {JSON.stringify(config, null, 2)}
            </pre>

            <div className="mt-4 text-sm text-slate-300">Update config JSON</div>
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={JSON.stringify(config, null, 2)}
              className="mt-2 h-56 w-full rounded border border-slate-700 bg-slate-950/50 p-3 text-xs text-slate-100"
            />
            <button
              onClick={save}
              disabled={updateMutation.isPending || !draft.trim()}
              className="mt-3 rounded-md bg-blue-600 px-3 py-2 text-sm text-white disabled:opacity-60"
            >
              {updateMutation.isPending ? "Saving..." : "Save Config"}
            </button>
          </>
        ) : configQuery.isLoading ? (
          <div className="av-skeleton h-40 rounded-lg" />
        ) : (
          <EmptyState message="Config endpoint not available for this user permission." />
        )}
      </Panel>
    </div>
  );
}
