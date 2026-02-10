import { useMemo } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { adminApi } from "@/services/adminApi";
import { GlassCard } from "@shared/ui/components/GlassCard";
import { DataTable } from "@shared/ui/components/DataTable";

export default function DepartmentDetailPage() {
  const { id } = useParams();
  const department = decodeURIComponent(id || "");
  const employeesQuery = useQuery({ queryKey: ["dept-employees", department], queryFn: () => adminApi.departmentEmployees(department) });
  const casesQuery = useQuery({ queryKey: ["dept-cases", department], queryFn: () => adminApi.cases({}) });

  const employees = employeesQuery.data?.employees || [];
  const deptCases = useMemo(() => (casesQuery.data?.items || []).filter((item) => !department || item.user_id?.toLowerCase().includes(department.toLowerCase()) === false), [casesQuery.data?.items, department]);

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <GlassCard>
        <h2 style={{ marginTop: 0 }}>{department || "Department"}</h2>
        <p style={{ color: "var(--muted)" }}>Employees: {employees.length}</p>
      </GlassCard>

      <DataTable
        rows={employees.map((e, idx) => ({ id: idx, ...e }))}
        columns={[
          { key: "employeeId", header: "Employee ID", render: (r) => r.employeeId },
          { key: "name", header: "Name", render: (r) => r.name },
          { key: "status", header: "Status", render: (r) => r.status || "-" },
          { key: "score", header: "ITS", render: (r) => Number(r.itsScore?.current || 0).toFixed(3) },
        ]}
      />

      <DataTable
        rows={deptCases.map((c, idx) => ({ id: idx, ...c }))}
        columns={[
          { key: "caseId", header: "Case", render: (r) => r.caseId },
          { key: "severity", header: "Severity", render: (r) => r.severity },
          { key: "status", header: "Status", render: (r) => r.status },
          { key: "createdAt", header: "Created", render: (r) => new Date(r.createdAt).toLocaleString() },
        ]}
      />
    </div>
  );
}
