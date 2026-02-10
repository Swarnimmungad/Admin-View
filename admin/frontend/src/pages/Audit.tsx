import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/services/apiClient";
import { EmptyState, PageHeader, Panel } from "@/ui/AdminUi";

export default function Audit() {
  const [action, setAction] = useState("");

  const audit = useQuery({
    queryKey: ["audit", action],
    queryFn: () => apiClient.audit({ action: action || undefined, limit: 100 }),
  });

  return (
    <div>
      <PageHeader
        title="Audit Logs"
        subtitle="Append-only admin activity trail"
        actions={
          <input
            value={action}
            onChange={(e) => setAction(e.target.value)}
            placeholder="Filter action"
            className="rounded-lg border border-slate-700 bg-slate-900/40 px-3 py-2 text-sm text-slate-100"
          />
        }
      />

      <Panel className="p-4">
        {audit.data?.items?.length ? (
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-2 py-2">Time</th>
                  <th className="px-2 py-2">Action</th>
                  <th className="px-2 py-2">Actor</th>
                  <th className="px-2 py-2">Resource</th>
                  <th className="px-2 py-2">Reason</th>
                </tr>
              </thead>
              <tbody>
                {audit.data.items.map((item) => (
                  <tr key={item._id} className="border-t border-slate-800/80 text-slate-200">
                    <td className="px-2 py-2">{new Date(item.at || item.createdAt || "").toLocaleString()}</td>
                    <td className="px-2 py-2">{item.action}</td>
                    <td className="px-2 py-2">{item.actorId || "-"}</td>
                    <td className="px-2 py-2">{item.resourceType}:{item.resourceId}</td>
                    <td className="px-2 py-2">{item.reason || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : audit.isLoading ? (
          <div className="av-skeleton h-40 rounded-lg" />
        ) : (
          <EmptyState message="No audit entries available for this filter." />
        )}
      </Panel>
    </div>
  );
}
