import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/services/apiClient";
import { EmptyState, PageHeader, Panel } from "@/ui/AdminUi";

export default function DepartmentDetail() {
  const { id = "" } = useParams();
  const department = decodeURIComponent(id);

  const employeesQuery = useQuery({
    queryKey: ["department-employees", department],
    queryFn: () => apiClient.employees({ department }),
    enabled: !!department,
  });

  const casesQuery = useQuery({
    queryKey: ["cases-for-department", department],
    queryFn: () => apiClient.cases({ limit: 200 }),
    enabled: !!department,
  });

  const items = employeesQuery.data?.employees || [];
  const deptCases = useMemo(() => {
    const userIds = new Set(items.map((e) => e.employeeId));
    return (casesQuery.data?.items || []).filter((item) => item.user_id && userIds.has(item.user_id));
  }, [casesQuery.data?.items, items]);

  return (
    <div>
      <PageHeader
        title={department || "Department"}
        subtitle="Department-level risk and case context"
        actions={<Link to="/app/departments" className="rounded-md border border-slate-700 px-3 py-2 text-xs text-slate-200">Back</Link>}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel className="p-4">
          <h2 className="mb-3 text-sm font-medium text-slate-200">Employees</h2>
          {items.length ? (
            <ul className="space-y-2 text-sm">
              {items.map((emp) => (
                <li key={emp.employeeId} className="flex items-center justify-between rounded-lg border border-slate-800 p-2 text-slate-200">
                  <span>{emp.name}</span>
                  <span className="text-xs text-slate-400">ITS {(emp.itsScore?.current || 0).toFixed(3)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState message="No employees found for this department." />
          )}
        </Panel>

        <Panel className="p-4">
          <h2 className="mb-3 text-sm font-medium text-slate-200">Department cases</h2>
          {deptCases.length ? (
            <ul className="space-y-2 text-sm">
              {deptCases.slice(0, 20).map((c) => (
                <li key={c.caseId} className="flex items-center justify-between rounded-lg border border-slate-800 p-2 text-slate-200">
                  <span>#{c.caseId}</span>
                  <span className="text-xs uppercase text-slate-400">{c.status}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState message="No cases for this department yet." />
          )}
        </Panel>
      </div>
    </div>
  );
}
