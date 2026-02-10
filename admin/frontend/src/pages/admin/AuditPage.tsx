import { useQuery } from "@tanstack/react-query";
import { adminApi } from "@/services/adminApi";
import { DataTable } from "@shared/ui/components/DataTable";

export default function AuditPage() {
  const query = useQuery({ queryKey: ["audit"], queryFn: () => adminApi.audit() });

  return (
    <DataTable
      rows={(query.data?.items || []).map((a, idx) => ({ id: idx, ...a }))}
      columns={[
        { key: "at", header: "Time", render: (r) => new Date(r.at).toLocaleString() },
        { key: "action", header: "Action", render: (r) => r.action },
        { key: "actor", header: "Actor", render: (r) => r.actorId || "system" },
        { key: "resource", header: "Resource", render: (r) => `${r.resourceType}:${r.resourceId}` },
      ]}
      emptyText="No audit entries"
    />
  );
}
