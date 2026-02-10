import { useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { apiClient } from "@/services/apiClient";
import { Card } from "@shared/ui/components/Card";
import { SectionHeader } from "@shared/ui/components/SectionHeader";
import { StatCard } from "@shared/ui/components/StatCard";
import { Skeleton } from "@shared/ui/components/Skeleton";
import { useEntranceAnimation } from "@shared/animation/useEntranceAnimation";

export default function Dashboard() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEntranceAnimation(rootRef);

  const dashboard = useQuery({
    queryKey: ["admin-dashboard"],
    queryFn: () => apiClient.dashboard(),
    refetchInterval: 30000,
  });

  const chart = useQuery({
    queryKey: ["admin-chart", "daily"],
    queryFn: () => apiClient.chartData("daily", 20),
  });

  const dept = useQuery({
    queryKey: ["admin-departments"],
    queryFn: () => apiClient.departmentRisk(),
  });

  const severityData = useMemo(() => {
    const alerts = dashboard.data?.data.alerts || [];
    const levels = ["low", "medium", "high", "critical"];
    return levels.map((level) => ({
      name: level,
      value: alerts.filter((a) => a.severity === level).length,
    }));
  }, [dashboard.data?.data.alerts]);

  const stats = dashboard.data?.data.stats;

  return (
    <div ref={rootRef}>
      <SectionHeader
        title="Risk Dashboard"
        subtitle="Real-time insider risk overview"
      />

      <div className="su-grid" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))", marginBottom: 16 }}>
        {dashboard.isLoading || !stats ? (
          Array.from({ length: 4 }).map((_, i) => <div key={i} className="js-entrance"><Skeleton height={112} /></div>)
        ) : (
          <>
            <div className="js-entrance"><StatCard title="Employees" value={stats.totalEmployees} /></div>
            <div className="js-entrance"><StatCard title="Active Sessions" value={stats.activeSessions} /></div>
            <div className="js-entrance"><StatCard title="High Risk" value={stats.highRiskEmployees} /></div>
            <div className="js-entrance"><StatCard title="Avg ITS" value={stats.averageITSScore.toFixed(3)} /></div>
          </>
        )}
      </div>

      <div className="su-grid su-grid-dashboard" style={{ marginBottom: 16 }}>
        <Card className="js-entrance" style={{ gridColumn: "span 8", padding: 16 }}>
          <SectionHeader title="Risk Score Trend" />
          <div style={{ height: 320 }}>
            {chart.data?.data?.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chart.data.data}>
                  <defs>
                    <linearGradient id="riskGradLight" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.45} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.05} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#e2e8f0" strokeDasharray="4 4" />
                  <XAxis dataKey="time" tick={{ fill: "#64748b", fontSize: 12 }} />
                  <YAxis domain={[0, 1]} tick={{ fill: "#64748b", fontSize: 12 }} />
                  <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", background: "#fff" }} />
                  <Area type="monotone" dataKey="threatScore" stroke="#3b82f6" fill="url(#riskGradLight)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <Skeleton height={300} />
            )}
          </div>
        </Card>

        <Card className="js-entrance" style={{ gridColumn: "span 4", padding: 16 }}>
          <SectionHeader title="Alerts by Severity" />
          <div style={{ height: 320 }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={severityData} dataKey="value" nameKey="name" outerRadius={90} innerRadius={48} fill="#3b82f6" />
                <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e2e8f0", background: "#fff" }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card className="js-entrance" style={{ padding: 16 }}>
        <SectionHeader title="Top Departments" subtitle="Current risk distribution" />
        <div style={{ overflow: "auto" }}>
          <table style={{ width: "100%", fontSize: 14 }}>
            <thead>
              <tr style={{ color: "var(--su-text-muted)", textAlign: "left" }}>
                <th style={{ padding: "8px 6px" }}>Department</th>
                <th style={{ padding: "8px 6px" }}>Employees</th>
                <th style={{ padding: "8px 6px" }}>Avg ITS</th>
                <th style={{ padding: "8px 6px" }}>Active Alerts</th>
              </tr>
            </thead>
            <tbody>
              {(dept.data?.departments || []).slice(0, 8).map((d) => (
                <tr key={d.name} style={{ borderTop: "1px solid var(--su-border)" }}>
                  <td style={{ padding: "10px 6px" }}>{d.name}</td>
                  <td style={{ padding: "10px 6px" }}>{d.employees}</td>
                  <td style={{ padding: "10px 6px" }}>{d.avgThreatScore.toFixed(3)}</td>
                  <td style={{ padding: "10px 6px" }}>{d.activeAlerts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
