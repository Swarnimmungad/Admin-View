import { Outlet, useNavigate } from "react-router-dom";
import { useMemo, useRef } from "react";
import { Gauge, Building2, ShieldAlert, Activity, Settings, Scale, LogOut } from "lucide-react";
import { AppShell as SharedAppShell } from "@shared/ui/components/Layout/AppShell";
import { Page } from "@shared/ui/components/Layout/Page";
import { IconButton } from "@shared/ui/components/IconButton";
import { useAdminAuth } from "@/routes/adminAuth";
import { useRouteTransition } from "@shared/animation/useRouteTransition";

export const AppShell = () => {
  const { user, logout } = useAdminAuth();
  const navigate = useNavigate();
  const routeRef = useRef<HTMLDivElement | null>(null);
  useRouteTransition(routeRef);

  const nav = useMemo(
    () => [
      { to: "/app/dashboard", label: "Dashboard", icon: <Gauge size={16} /> },
      { to: "/app/departments", label: "Departments", icon: <Building2 size={16} /> },
      { to: "/app/cases", label: "Cases", icon: <ShieldAlert size={16} /> },
      { to: "/app/monitoring", label: "Monitoring", icon: <Activity size={16} /> },
      { to: "/app/settings", label: "Settings", icon: <Settings size={16} /> },
      { to: "/app/audit", label: "Audit", icon: <Scale size={16} /> },
    ],
    []
  );

  return (
    <SharedAppShell
      title="AdminView"
      subtitle="Admin Console"
      nav={nav}
      searchPlaceholder="Search users, cases, rules"
      rightActions={
        <IconButton
          aria-label="logout"
          onClick={() => {
            logout();
            navigate("/login", { replace: true });
          }}
        >
          <LogOut size={14} />
        </IconButton>
      }
      userName={user?.username || "admin"}
    >
      <Page>
        <div ref={routeRef}>
          <Outlet />
        </div>
      </Page>
    </SharedAppShell>
  );
};
