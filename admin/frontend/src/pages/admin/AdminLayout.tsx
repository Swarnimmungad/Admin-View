import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { Activity, Building2, FileWarning, LayoutDashboard, Scale, Settings, Shield } from "lucide-react";
import { AppShell } from "@shared/ui/components/AppShell";
import { SidebarRail } from "@shared/ui/components/SidebarRail";
import { Topbar } from "@shared/ui/components/Topbar";
import { AvatarBadge } from "@shared/ui/components/AvatarBadge";
import { useAdminAuth } from "@/routes/adminAuth";

export default function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAdminAuth();

  const nav = [
    { to: "/admin/app/dashboard", label: "Dashboard", icon: <LayoutDashboard size={16} /> },
    { to: "/admin/app/departments", label: "Departments", icon: <Building2 size={16} /> },
    { to: "/admin/app/cases", label: "Cases", icon: <FileWarning size={16} /> },
    { to: "/admin/app/audit", label: "Audit", icon: <Scale size={16} /> },
    { to: "/admin/app/settings", label: "Settings", icon: <Settings size={16} /> },
  ];

  return (
    <AppShell
      sidebar={
        <SidebarRail
          title="Admin"
          items={nav.map((item) => ({
            ...item,
            active: location.pathname === item.to,
            onClick: () => navigate(item.to),
          }))}
        />
      }
      topbar={
        <Topbar
          title="AdminView Security Console"
          subtitle="Threat analytics and case workflows"
          left={<Shield size={18} color="var(--accent-3)" />}
          right={
            <>
              <div className="pill"><Activity size={14} /> Live</div>
              <AvatarBadge initials={(user?.username || "AD").slice(0, 2).toUpperCase()} meta={<span style={{ color: "var(--muted)", fontSize: 12 }}>{user?.role || "admin"}</span>} />
              <button
                className="btn-primary"
                onClick={() => {
                  logout();
                  navigate("/admin/login", { replace: true });
                }}
              >
                Logout
              </button>
            </>
          }
        />
      }
    >
      <Outlet />
    </AppShell>
  );
}
