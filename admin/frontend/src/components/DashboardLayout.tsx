import { useState, useEffect } from "react";
import {
  Bell,
  Shield,
  Users,
  Activity,
  Settings,
  Menu,
  BarChart3,
  Camera,
  Clock,
  AlertTriangle,
  FolderKanban,
  Sliders,
  LineChart,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { threatGuardAPI } from "@/services/api";

interface DashboardLayoutProps {
  children: React.ReactNode;
  activeTab: string;
  onTabChange: (tab: string) => void;
  alertCount?: number;
}

const navigation = [
  { id: "overview", label: "Overview", icon: BarChart3 },
  { id: "cases", label: "Cases", icon: FolderKanban },
  { id: "employees", label: "Employees", icon: Users },
  { id: "screenshots", label: "Screenshots", icon: Camera },
  { id: "events", label: "Events", icon: Clock },
  { id: "alerts", label: "Alerts", icon: AlertTriangle },
  { id: "monitoring", label: "Monitoring", icon: LineChart },
  { id: "config", label: "Config", icon: Sliders },
  { id: "settings", label: "Settings", icon: Settings },
];

export function DashboardLayout({
  children,
  activeTab,
  onTabChange,
  alertCount = 0,
}: DashboardLayoutProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [pendingAlerts, setPendingAlerts] = useState(0);
  const [totalAlerts, setTotalAlerts] = useState(0);

  useEffect(() => {
    fetchPendingAlertsCount();
    const interval = setInterval(fetchPendingAlertsCount, 10000); // Check every 10 seconds
    return () => clearInterval(interval);
  }, []);

  const fetchPendingAlertsCount = async () => {
    try {
      const response = await threatGuardAPI.getAlerts({ limit: 100 });
      if (response.success && response.alerts) {
        const pending = response.alerts.filter((alert) =>
          ["new", "pending", "investigating"].includes(alert.status)
        ).length;

        const total = response.alerts.length;

        setPendingAlerts(pending);
        setTotalAlerts(total);
      }
    } catch {
      // Use 0 for pending if there's an error
      setPendingAlerts(0);
    }
  };

  // Use pending alerts count (not total)
  const displayAlertCount = pendingAlerts;

  return (
    <div className="min-h-screen bg-slate-950">
      {/* Header - DARK THEME */}
      <header className="border-b border-slate-800 bg-slate-950 shadow-lg">
        <div className="flex h-16 items-center justify-between px-6">
          <div className="flex items-center gap-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              className="text-gray-400 hover:text-white hover:bg-gray-800"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <div className="flex items-center gap-3">
              <div className="flex h-8 w-8 items-center justify-center rounded bg-blue-600">
                <Shield className="h-5 w-5 text-white" />
              </div>
              <div>
                <h1 className="text-lg font-semibold text-white">
                  AdminView
                </h1>
                <p className="text-xs text-gray-400">
                  Insider Threat Detection System
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4">
            {/* NOTIFICATIONS WITH REAL-TIME PENDING COUNT */}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onTabChange("alerts")}
              className="relative text-gray-400 hover:text-white hover:bg-gray-800"
              title={`${displayAlertCount} pending alerts`}
            >
              <Bell className="h-5 w-5" />
              {displayAlertCount > 0 && (
                <Badge className="absolute -right-1 -top-1 h-5 w-5 rounded-full bg-red-600 p-0 text-xs text-white animate-pulse">
                  {displayAlertCount > 99 ? "99+" : displayAlertCount}
                </Badge>
              )}
            </Button>

            {/* SYSTEM STATUS WITH REAL ALERT INFO */}
            <div className="flex items-center gap-2 text-sm">
              <div className="w-2 h-2 rounded-full bg-sky-500"></div>
              <span className="text-gray-400">System Online</span>
              {totalAlerts > 0 && (
                <span className="text-xs text-gray-500 ml-2">
                  • {totalAlerts} alerts tracked
                </span>
              )}
            </div>

            {/* Admin Profile */}
            <div
              className="flex items-center gap-2 cursor-pointer"
              onClick={() => onTabChange("admin-profile")}
            >
              <div
                className="w-8 h-8 rounded-full bg-gray-700 flex items-center justify-center hover:bg-gray-600 transition-colors"
                title="Admin Profile"
              >
                <span className="text-xs font-medium text-white">AD</span>
              </div>
              <span className="text-sm text-gray-400">Admin</span>
            </div>
          </div>
        </div>
      </header>

      <div className="flex h-[calc(100vh-4rem)]">
        {/* Sidebar - DARK THEME */}
        <aside
          className={cn(
            "border-r border-slate-800 bg-slate-950 transition-all duration-300",
            sidebarCollapsed ? "w-16" : "w-64"
          )}
        >
          <nav className="p-4 space-y-2">
            {navigation.map((item) => (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={cn(
                  "w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-all duration-200 relative",
                  "hover:bg-gray-800 hover:text-white",
                  activeTab === item.id
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-gray-400 hover:text-white"
                )}
              >
                <item.icon className="h-5 w-5 flex-shrink-0" />
                {!sidebarCollapsed && (
                  <span className="font-medium">{item.label}</span>
                )}

                {/* SHOW PENDING ALERT COUNT ONLY */}
                {!sidebarCollapsed &&
                  item.id === "alerts" &&
                  displayAlertCount > 0 && (
                    <Badge className="ml-auto bg-red-600 text-white text-xs animate-pulse">
                      {displayAlertCount > 99 ? "99+" : displayAlertCount}
                    </Badge>
                  )}

                {/* COLLAPSED SIDEBAR ALERT COUNT */}
                {sidebarCollapsed &&
                  item.id === "alerts" &&
                  displayAlertCount > 0 && (
                    <Badge className="absolute -right-1 -top-1 h-4 w-4 rounded-full bg-red-600 p-0 text-xs text-white animate-pulse">
                      {displayAlertCount > 9 ? "9+" : displayAlertCount}
                    </Badge>
                  )}
              </button>
            ))}

            {/* SYNC STATUS WITH REAL ALERT INFO */}
            {!sidebarCollapsed && (
              <div className="mt-8 p-3 bg-gray-800 rounded-lg border border-gray-700">
                <div className="flex items-center gap-2 text-xs">
                  <div className="w-2 h-2 rounded-full bg-sky-500 animate-pulse"></div>
                  <span className="text-sky-400">Real-time Sync Active</span>
                </div>
                <div className="text-xs text-gray-500 mt-1">
                  Last sync: Just now
                </div>
                {/* SHOW REAL ALERT STATUS */}
                {totalAlerts > 0 && (
                  <div className="text-xs text-gray-500 mt-1 pt-1 border-t border-gray-700">
                    {displayAlertCount > 0 ? (
                      <span className="text-red-400">
                        {displayAlertCount} alerts need attention
                      </span>
                    ) : (
                      <span className="text-sky-400">
                        All {totalAlerts} alerts reviewed
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </nav>
        </aside>

        {/* Main Content - DARK BACKGROUND */}
        <main className="flex-1 overflow-auto bg-slate-950">
          <div className="h-full p-6">{children}</div>
        </main>
      </div>
    </div>
  );
}



