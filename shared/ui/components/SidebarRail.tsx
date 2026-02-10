import type { ReactNode } from "react";

export type RailItem = {
  to: string;
  label: string;
  icon: ReactNode;
  active?: boolean;
  onClick?: () => void;
};

export function SidebarRail({ items, title }: { items: RailItem[]; title: string }) {
  return (
    <aside className="glass-strong" style={{ width: 88, minHeight: "calc(100vh - 24px)", padding: 12, position: "sticky", top: 12 }}>
      <div style={{ display: "grid", placeItems: "center", marginBottom: 16, fontSize: 11, color: "var(--muted)", textAlign: "center" }}>{title}</div>
      <nav style={{ display: "grid", gap: 8 }}>
        {items.map((item) => (
          <button
            key={item.to}
            onClick={item.onClick}
            className="glow-hover"
            title={item.label}
            style={{
              borderRadius: 14,
              border: `1px solid ${item.active ? "rgba(168,85,247,0.45)" : "var(--border)"}`,
              background: item.active ? "rgba(168,85,247,0.2)" : "rgba(255,255,255,0.04)",
              color: "var(--text)",
              height: 48,
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
            }}
          >
            {item.icon}
          </button>
        ))}
      </nav>
    </aside>
  );
}
