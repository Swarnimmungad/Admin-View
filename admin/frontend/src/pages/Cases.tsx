import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/services/apiClient";
import { EmptyState, PageHeader, Panel } from "@/ui/AdminUi";

const severities = ["all", "low", "medium", "high", "critical"];
const statuses = ["all", "open", "acknowledged", "escalated", "closed"];

export default function Cases() {
  const [severity, setSeverity] = useState("all");
  const [status, setStatus] = useState("all");

  const { data, isLoading } = useQuery({
    queryKey: ["cases", severity, status],
    queryFn: () =>
      apiClient.cases({
        severity: severity === "all" ? undefined : severity,
        status: status === "all" ? undefined : status,
        limit: 100,
      }),
  });

  const items = useMemo(() => data?.items || [], [data?.items]);

  return (
    <div>
      <PageHeader
        title="Cases"
        subtitle="Review and action incident queues"
        actions={
          <>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900/40 px-3 py-2 text-sm text-slate-100"
            >
              {severities.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900/40 px-3 py-2 text-sm text-slate-100"
            >
              {statuses.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </>
        }
      />

      <Panel className="p-4">
        {isLoading ? (
          <div className="grid gap-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="av-skeleton h-11 rounded-lg" />
            ))}
          </div>
        ) : items.length ? (
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-2 py-2">Case</th>
                  <th className="px-2 py-2">Severity</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Score</th>
                  <th className="px-2 py-2">Created</th>
                  <th className="px-2 py-2">Open</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.caseId} className="border-t border-slate-800/80 text-slate-200">
                    <td className="px-2 py-2">{item.caseId}</td>
                    <td className="px-2 py-2 uppercase">{item.severity}</td>
                    <td className="px-2 py-2 uppercase">{item.status}</td>
                    <td className="px-2 py-2">{(item.final_score || 0).toFixed(3)}</td>
                    <td className="px-2 py-2">{new Date(item.createdAt).toLocaleString()}</td>
                    <td className="px-2 py-2">
                      <Link
                        to={`/app/cases/${item.caseId}`}
                        className="rounded-md border border-blue-500/40 px-2 py-1 text-xs text-blue-200"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState message="No cases for selected filters." />
        )}
      </Panel>
    </div>
  );
}
