import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/services/apiClient";
import { EmptyState, PageHeader, Panel } from "@/ui/AdminUi";

export default function Departments() {
  const [search, setSearch] = useState("");
  const navigate = useNavigate();

  const { data, isLoading } = useQuery({
    queryKey: ["departments"],
    queryFn: () => apiClient.departmentRisk(),
  });

  const rows = useMemo(() => {
    const input = data?.departments || [];
    const q = search.trim().toLowerCase();
    if (!q) return input;
    return input.filter((d) => d.name.toLowerCase().includes(q));
  }, [data?.departments, search]);

  return (
    <div>
      <PageHeader
        title="Departments"
        subtitle="Filter and open a department dashboard"
        actions={
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search department"
            className="rounded-lg border border-slate-700 bg-slate-900/40 px-3 py-2 text-sm text-slate-100"
          />
        }
      />

      <Panel className="p-4">
        {isLoading ? (
          <div className="grid gap-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="av-skeleton h-12 rounded-lg" />
            ))}
          </div>
        ) : rows.length ? (
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-2 py-2">Department</th>
                  <th className="px-2 py-2">Employees</th>
                  <th className="px-2 py-2">Avg ITS</th>
                  <th className="px-2 py-2">Risk</th>
                  <th className="px-2 py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.name} className="border-t border-slate-800/80 text-slate-200">
                    <td className="px-2 py-2">{row.name}</td>
                    <td className="px-2 py-2">{row.employees}</td>
                    <td className="px-2 py-2">{row.avgThreatScore.toFixed(3)}</td>
                    <td className="px-2 py-2">{row.riskLevel}</td>
                    <td className="px-2 py-2">
                      <button
                        className="rounded-md border border-blue-500/30 bg-blue-600/15 px-2 py-1 text-xs text-blue-200"
                        onClick={() => navigate(`/app/departments/${encodeURIComponent(row.name)}`)}
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState message="No departments found." />
        )}
      </Panel>
    </div>
  );
}
