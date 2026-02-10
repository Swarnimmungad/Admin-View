import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { Avatar } from "../Avatar";
import { Input } from "../Input";
import { IconButton } from "../IconButton";

export interface ShellNavItem {
  to: string;
  label: string;
  icon?: ReactNode;
}

export const AppShell = ({
  title,
  subtitle,
  nav,
  searchPlaceholder,
  rightActions,
  userName,
  children,
}: {
  title: string;
  subtitle?: string;
  nav: ShellNavItem[];
  searchPlaceholder?: string;
  rightActions?: ReactNode;
  userName: string;
  children: ReactNode;
}) => {
  return (
    <div className="su-app-shell su-shell-grid">
      <aside className="su-sidebar" style={{ borderRadius: 24, margin: 14, padding: 16, height: "calc(100vh - 28px)", position: "sticky", top: 14 }}>
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 700 }}>{title}</div>
          {subtitle ? <div style={{ fontSize: 12, color: "var(--su-text-muted)" }}>{subtitle}</div> : null}
        </div>
        <nav style={{ display: "grid", gap: 8 }}>
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              style={({ isActive }) => ({
                display: "flex",
                alignItems: "center",
                gap: 10,
                borderRadius: 14,
                border: `1px solid ${isActive ? "rgba(59,130,246,0.3)" : "transparent"}`,
                background: isActive ? "#eef5ff" : "transparent",
                color: "var(--su-text)",
                padding: "10px 12px",
                textDecoration: "none",
                fontSize: 14,
                fontWeight: 600,
              })}
            >
              {item.icon}
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div style={{ minWidth: 0, padding: "14px 14px 14px 0" }}>
        <header className="su-topbar" style={{ borderRadius: 20, padding: 12, display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ flex: 1, maxWidth: 420 }}>
            <Input placeholder={searchPlaceholder || "Search"} />
          </div>
          <IconButton aria-label="notifications">??</IconButton>
          {rightActions}
          <Avatar name={userName} />
        </header>
        <main style={{ paddingTop: 14 }}>{children}</main>
      </div>
    </div>
  );
};
