import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { adminApi } from "@/services/adminApi";
import { DataTable } from "@shared/ui/components/DataTable";
import { EmptyState } from "@shared/ui/components/EmptyState";

export default function DepartmentsPage() {
  const query = useQuery({ queryKey: ["departments"], queryFn: () => adminApi.departments() });

  const rows = query.data?.departments || [];

  if (!rows.length) {
    return <EmptyState title="No departments" message="No department analytics available." />;
  }

  return (
    <DataTable
      rows={rows.map((d, idx) => ({ id: idx, ...d }))}
      columns={[
        { key: "name", header: "Department", render: (r) => <Link to={`/admin/app/departments/${encodeURIComponent(r.name)}`} style={{ color: "var(--accent-3)" }}>{r.name}</Link> },
        { key: "employees", header: "Employees", render: (r) => r.employees },
        { key: "score", header: "Avg ITS", render: (r) => Number(r.avgThreatScore || 0).toFixed(3) },
        { key: "risk", header: "Risk", render: (r) => String(r.riskLevel || "-").toUpperCase() },
      ]}
    />
  );
}
