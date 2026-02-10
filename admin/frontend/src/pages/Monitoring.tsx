import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/services/apiClient";
import { EmptyState, MetricCard, PageHeader, Panel } from "@/ui/AdminUi";

export default function Monitoring() {
  const drift = useQuery({
    queryKey: ["drift-metrics"],
    queryFn: () => apiClient.driftMetrics(),
  });

  const fatigue = useQuery({
    queryKey: ["alert-fatigue"],
    queryFn: () => apiClient.alertFatigue(),
  });

  return (
    <div>
      <PageHeader title="Monitoring" subtitle="Model drift and alert fatigue metrics" />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Drift Records" value={drift.data?.items?.length || 0} />
        <MetricCard label="Alert Fatigue Records" value={fatigue.data?.items?.length || 0} />
        <MetricCard label="Drift Status" value={drift.isError ? "Error" : "Healthy"} />
        <MetricCard label="Fatigue Status" value={fatigue.isError ? "Error" : "Healthy"} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel className="p-4">
          <h2 className="mb-3 text-sm font-medium text-slate-200">Drift Metrics</h2>
          {drift.data?.items?.length ? (
            <pre className="max-h-80 overflow-auto rounded border border-slate-800 bg-slate-950/50 p-3 text-xs text-slate-300">
              {JSON.stringify(drift.data.items.slice(0, 25), null, 2)}
            </pre>
          ) : (
            <EmptyState message="No drift metrics." />
          )}
        </Panel>

        <Panel className="p-4">
          <h2 className="mb-3 text-sm font-medium text-slate-200">Alert Fatigue</h2>
          {fatigue.data?.items?.length ? (
            <pre className="max-h-80 overflow-auto rounded border border-slate-800 bg-slate-950/50 p-3 text-xs text-slate-300">
              {JSON.stringify(fatigue.data.items.slice(0, 25), null, 2)}
            </pre>
          ) : (
            <EmptyState message="No alert fatigue metrics." />
          )}
        </Panel>
      </div>
    </div>
  );
}
