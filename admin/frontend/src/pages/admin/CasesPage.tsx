import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { adminApi } from "@/services/adminApi";
import { DataTable } from "@shared/ui/components/DataTable";
import { Tabs } from "@shared/ui/components/Tabs";

export default function CasesPage() {
  const [severity, setSeverity] = useState("");
  const query = useQuery({ queryKey: ["cases", severity], queryFn: () => adminApi.cases({ severity: severity || undefined }) });

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <Tabs
        value={severity || "all"}
        onChange={(v) => setSeverity(v === "all" ? "" : v)}
        items={[
          { value: "all", label: "All" },
          { value: "low", label: "Low" },
          { value: "medium", label: "Medium" },
          { value: "high", label: "High" },
          { value: "critical", label: "Critical" },
        ]}
      />

      <DataTable
        rows={(query.data?.items || []).map((c, idx) => ({ id: idx, ...c }))}
        columns={[
          { key: "case", header: "Case", render: (r) => <Link to={`/admin/app/cases/${r.caseId}`} style={{ color: "var(--accent-3)" }}>{r.caseId}</Link> },
          { key: "severity", header: "Severity", render: (r) => r.severity },
          { key: "status", header: "Status", render: (r) => r.status },
          { key: "created", header: "Created", render: (r) => new Date(r.createdAt).toLocaleString() },
        ]}
      />
    </div>
  );
}
