import type { ReactNode } from "react";

export function AvatarBadge({ initials, meta }: { initials: string; meta?: ReactNode }) {
  return (
    <div className="pill" style={{ gap: 10 }}>
      <div style={{ width: 32, height: 32, borderRadius: 999, background: "var(--grad-accent)", display: "grid", placeItems: "center", fontWeight: 700 }}>
        {initials}
      </div>
      {meta}
    </div>
  );
}
