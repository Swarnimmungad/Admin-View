import type { ReactNode } from "react";

export function Topbar({
  title,
  subtitle,
  left,
  right,
}: {
  title: string;
  subtitle?: string;
  left?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <header className="glass-strong" style={{ padding: 14, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        {left}
        <div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{title}</div>
          {subtitle ? <div style={{ fontSize: 12, color: "var(--muted)" }}>{subtitle}</div> : null}
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>{right}</div>
    </header>
  );
}
