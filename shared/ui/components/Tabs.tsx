import type { ReactNode } from "react";

export function Tabs({
  value,
  items,
  onChange,
}: {
  value: string;
  items: Array<{ value: string; label: string; icon?: ReactNode }>;
  onChange: (value: string) => void;
}) {
  return (
    <div className="glass" style={{ display: "inline-flex", gap: 8, padding: 6, borderRadius: 999 }}>
      {items.map((item) => (
        <button
          key={item.value}
          onClick={() => onChange(item.value)}
          className="glow-hover"
          style={{
            borderRadius: 999,
            border: "1px solid transparent",
            background: value === item.value ? "rgba(168,85,247,0.25)" : "transparent",
            color: "var(--text)",
            padding: "8px 12px",
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          {item.icon}
          {item.label}
        </button>
      ))}
    </div>
  );
}
