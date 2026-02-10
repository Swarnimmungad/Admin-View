import {
  Activity,
  Building2,
  Gauge,
  Scale,
  Settings,
  ShieldAlert,
} from "lucide-react";

export const appNav = [
  { to: "/app/dashboard", label: "Dashboard", icon: Gauge },
  { to: "/app/departments", label: "Departments", icon: Building2 },
  { to: "/app/cases", label: "Cases", icon: ShieldAlert },
  { to: "/app/monitoring", label: "Monitoring", icon: Activity },
  { to: "/app/settings", label: "Settings", icon: Settings },
  { to: "/app/audit", label: "Audit", icon: Scale },
] as const;
