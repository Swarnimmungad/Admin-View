import type { ReactNode } from "react";

export const SectionHeader = ({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) => (
  <div style={{ marginBottom: 14, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
    <div>
      <h2 style={{ margin: 0, fontSize: 24, lineHeight: 1.2 }}>{title}</h2>
      {subtitle ? <p style={{ margin: "6px 0 0", color: "var(--su-text-muted)", fontSize: 14 }}>{subtitle}</p> : null}
    </div>
    {actions}
  </div>
);
