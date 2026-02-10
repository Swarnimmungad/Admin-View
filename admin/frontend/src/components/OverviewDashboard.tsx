import { useState, useEffect } from "react";
import {
  Shield,
  Users,
  AlertTriangle,
  Activity,
  TrendingUp,
  Clock,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ThreatChart } from "@/components/ThreatChart";
import { threatGuardAPI } from "@/services/api";
import DepartmentRiskOverview from "./DepartmentRiskOverview";
interface Employee {
  id: string;
  name: string;
  department: string;
  itsScore: number;
  status: "online" | "offline" | "away";
  riskLevel: "low" | "medium" | "high" | "critical";
  suspiciousEvents: number;
}

interface Alert {
  id: string;
  severity: "low" | "medium" | "high" | "critical";
  acknowledged: boolean;
}

interface OverviewDashboardProps {
  employees: Employee[];
  alerts: Alert[];
}

export function OverviewDashboard({
  employees,
  alerts,
}: OverviewDashboardProps) {
  const [analyticsData, setAnalyticsData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchAnalyticsData();
  }, []);

  const fetchAnalyticsData = async () => {
    try {
      const response = await threatGuardAPI.getAnalyticsOverview("daily");
      if (response.success) {
        setAnalyticsData(response.data);
      }
    } catch (error) {
      console.error("Failed to fetch analytics:", error);
    } finally {
      setLoading(false);
    }
  };

  // Calculate metrics from REAL data only
  const totalEmployees = employees.length;
  const onlineEmployees = employees.filter(
    (emp) => emp.status === "online"
  ).length;
  const criticalAlerts = alerts.filter(
    (alert) => alert.severity === "critical" && !alert.acknowledged
  ).length;
  const highRiskEmployees = employees.filter(
    (emp) => emp.itsScore >= 0.7
  ).length;

  // Calculate average ITS score
  const avgITSScore =
    employees.length > 0
      ? employees.reduce((sum, emp) => sum + emp.itsScore, 0) / employees.length
      : 0;

  // Get threat trend
  const threatTrend = highRiskEmployees > totalEmployees * 0.2 ? "up" : "down";

  // Department breakdown from REAL data
  const departmentStats = employees.reduce((acc, emp) => {
    if (!acc[emp.department]) {
      acc[emp.department] = { total: 0, highRisk: 0 };
    }
    acc[emp.department].total++;
    if (emp.itsScore >= 0.7) {
      acc[emp.department].highRisk++;
    }
    return acc;
  }, {} as Record<string, { total: number; highRisk: number }>);

  // Recent high-risk employees from REAL data
  const highRiskList = employees
    .filter((emp) => emp.itsScore >= 0.7)
    .sort((a, b) => b.itsScore - a.itsScore)
    .slice(0, 5);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="text-center py-12">
          <div className="text-muted-foreground">Loading overview data...</div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Key Metrics - BLACK CARDS */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {/* Total Employees - BLACK CARD */}
        <Card className="p-6 bg-slate-900 border-slate-800 text-white">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-gray-400">
                Total Employees
              </p>
              <p className="text-3xl font-bold text-white">{totalEmployees}</p>
              <p className="text-sm text-sky-400">{onlineEmployees} online</p>
            </div>
            <Users className="h-8 w-8 text-blue-400" />
          </div>
        </Card>

        {/* Critical Alerts - BLACK CARD */}
        <Card className="p-6 bg-slate-900 border-slate-800 text-white">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-gray-400">
                Critical Alerts
              </p>
              <p className="text-3xl font-bold text-red-400">
                {criticalAlerts}
              </p>
              <p className="text-sm text-gray-400">Requires attention</p>
            </div>
            <AlertTriangle className="h-8 w-8 text-red-400" />
          </div>
        </Card>

        {/* High Risk - BLACK CARD */}
        <Card className="p-6 bg-slate-900 border-slate-800 text-white">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-gray-400">High Risk</p>
              <p className="text-3xl font-bold text-orange-400">
                {highRiskEmployees}
              </p>
              <p className="text-sm text-gray-400">Employees</p>
            </div>
            <Shield className="h-8 w-8 text-orange-400" />
          </div>
        </Card>

        {/* Avg ITS Score - BLACK CARD */}
        <Card className="p-6 bg-slate-900 border-slate-800 text-white">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-gray-400">Avg ITS Score</p>
              <p className="text-3xl font-bold text-white">
                {avgITSScore.toFixed(3)}
              </p>
              <div className="flex items-center gap-1">
                <TrendingUp
                  className={`h-4 w-4 ${
                    threatTrend === "up" ? "text-red-400" : "text-sky-400"
                  }`}
                />
                <p
                  className={`text-sm ${
                    threatTrend === "up" ? "text-red-400" : "text-sky-400"
                  }`}
                >
                  {threatTrend === "up" ? "Increasing" : "Stable"}
                </p>
              </div>
            </div>
            <Activity className="h-8 w-8 text-sky-400" />
          </div>
        </Card>
      </div>

      {/* Charts and Analytics - BLACK CARDS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Threat Score Trends - BLACK CARD */}
        <Card className="p-6 bg-slate-900 border-slate-800 text-white">
          <h3 className="text-lg font-semibold mb-4 text-white">
            Threat Score Trends
          </h3>
          <ThreatChart />
        </Card>

        {/* Department Risk Overview - BLACK CARD */}
        <DepartmentRiskOverview></DepartmentRiskOverview>
      </div>

      {/* High Risk Employees - BLACK CARD */}
      <Card className="p-6 bg-slate-900 border-slate-800 text-white">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-white">
            High Risk Employees
          </h3>
          <Badge variant="destructive">{highRiskList.length}</Badge>
        </div>

        {highRiskList.length === 0 ? (
          <p className="text-center text-gray-400 py-8">
            No high-risk employees detected
          </p>
        ) : (
          <div className="space-y-3">
            {highRiskList.map((employee) => (
              <div
                key={employee.id}
                className="flex items-center justify-between p-3 bg-red-900/20 border border-red-800/30 rounded-lg"
              >
                <div className="flex items-center gap-3">
                  <div className="w-2 h-2 bg-red-500 rounded-full" />
                  <div>
                    <p className="font-medium text-white">{employee.name}</p>
                    <p className="text-sm text-gray-400">
                      {employee.department}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="destructive">
                    ITS: {employee.itsScore.toFixed(3)}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="border-gray-600 text-gray-300"
                  >
                    {employee.suspiciousEvents} events
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* System Status - BLACK CARD */}
      <Card className="p-6 bg-slate-900 border-slate-800 text-white">
        <h3 className="text-lg font-semibold mb-4 text-white">System Status</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="text-center">
            <div className="text-2xl font-bold text-sky-400">
              {onlineEmployees}
            </div>
            <div className="text-sm text-gray-400">Active Sessions</div>
          </div>
          <div className="text-center">
            <div className="text-2xl font-bold text-yellow-400">
              {alerts.filter((a) => !a.acknowledged).length}
            </div>
            <div className="text-sm text-gray-400">Pending Alerts</div>
          </div>
          <div className="text-center">
            <div className="text-2xl font-bold text-blue-400">
              {employees.filter((e) => e.status === "online").length}
            </div>
            <div className="text-sm text-gray-400">Monitored Users</div>
          </div>
        </div>
      </Card>
    </div>
  );
}
