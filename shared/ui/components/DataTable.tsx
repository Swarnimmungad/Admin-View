import type { ReactNode } from "react";
import { GlassCard } from "./GlassCard";

interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
}

export function DataTable<T extends { id?: string | number }>({ rows, columns, emptyText }: { rows: T[]; columns: Column<T>[]; emptyText?: string }) {
  return (
    <GlassCard>
      <div style={{ overflow: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column.key} style={{ textAlign: "left", color: "var(--muted)", padding: "10px 8px", borderBottom: "1px solid var(--border)" }}>
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} style={{ padding: 18, color: "var(--muted)" }}>
                  {emptyText || "No records"}
                </td>
              </tr>
            ) : (
              rows.map((row, idx) => (
                <tr key={(row.id as string) || idx}>
                  {columns.map((column) => (
                    <td key={column.key} style={{ padding: "10px 8px", borderBottom: "1px solid var(--border)" }}>
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </GlassCard>
  );
}
