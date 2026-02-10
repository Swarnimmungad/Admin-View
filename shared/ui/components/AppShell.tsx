import type { ReactNode } from "react";

export function AppShell({ sidebar, topbar, children, rightRail }: { sidebar: ReactNode; topbar: ReactNode; children: ReactNode; rightRail?: ReactNode }) {
  return (
    <div className="app-noise" style={{ minHeight: "100vh", padding: 12 }}>
      <div style={{ display: "grid", gridTemplateColumns: rightRail ? "88px minmax(0,1fr) 300px" : "88px minmax(0,1fr)", gap: 12 }}>
        {sidebar}
        <main style={{ display: "grid", gridTemplateRows: "auto 1fr", gap: 12 }}>
          {topbar}
          <div>{children}</div>
        </main>
        {rightRail ? <aside style={{ display: "block" }}>{rightRail}</aside> : null}
      </div>
    </div>
  );
}
