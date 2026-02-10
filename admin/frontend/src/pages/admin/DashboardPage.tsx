import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Area, AreaChart, Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { adminApi } from "@/services/adminApi";
import { GlassCard } from "@shared/ui/components/GlassCard";
import { StatCard } from "@shared/ui/components/StatCard";
import { DataTable } from "@shared/ui/components/DataTable";
import { Tabs } from "@shared/ui/components/Tabs";
import { SkeletonBlock } from "@shared/ui/components/SkeletonBlock";
import { ErrorBanner } from "@shared/ui/components/ErrorBanner";

export default function AdminDashboardPage() {
  const [range, setRange] = useState("daily");

  const dashboard = useQuery({ queryKey: ["monitoring-dashboard"], queryFn: () => adminApi.monitoringDashboard() });
  const chart = useQuery({ queryKey: ["chart", range], queryFn: () => adminApi.chartData(range, 20) });
  const depts = useQuery({ queryKey: ["departments"], queryFn: () => adminApi.departments() });
  const cases = useQuery({ queryKey: ["recent-cases"], queryFn: () => adminApi.cases({}) });

  const severityBars = useMemo(() => {
    const rows = (cases.data?.items || []) as Array<{ severity: string }>;
    const levels = ["low", "medium", "high", "critical"];
    return levels.map((level) => ({ level, count: rows.filter((r) => r.severity === level).length }));
  }, [cases.data?.items]);

  if (dashboard.isLoading || chart.isLoading) {
    return (
      <div style={{ display: "grid", gap: 12 }}>
        <SkeletonBlock height={120} />
        <SkeletonBlock height={320} />
      </div>
    );
  }

  const stats = dashboard.data?.statistics || dashboard.data?.stats || {};

  return (
    <div style={{ display: "grid", gap: 12 }}>
      {(dashboard.error || chart.error || depts.error || cases.error) ? (
        <ErrorBanner message="Some dashboard modules failed to load." />
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: 12 }}>
        <StatCard label="Total Cases" value={cases.data?.total || 0} />
        <StatCard label="High Risk" value={stats.highRiskSessions || stats.highRiskEmployees || 0} />
        <StatCard label="Employees" value={stats.totalEmployees || 0} />
        <StatCard label="Active Sessions" value={stats.activeSessions || 0} />
      </div>

      <Tabs
        value={range}
        onChange={setRange}
        items={[
          { value: "hourly", label: "Hourly" },
          { value: "daily", label: "Daily" },
          { value: "weekly", label: "Weekly" },
        ]}
      />

      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12 }}>
        <GlassCard>
          <h3 style={{ marginTop: 0 }}>ITS Trend</h3>
          <div style={{ height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chart.data?.data || []}>
                <defs>
                  <linearGradient id="riskArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#A855F7" stopOpacity={0.75} />
                    <stop offset="95%" stopColor="#A855F7" stopOpacity={0.08} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="time" tick={{ fill: "#d1c4f7" }} />
                <YAxis domain={[0, 1]} tick={{ fill: "#d1c4f7" }} />
                <Tooltip contentStyle={{ background: "#0f1326", border: "1px solid var(--border)", borderRadius: 12 }} />
                <Area type="monotone" dataKey="threatScore" stroke="#C084FC" fill="url(#riskArea)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>

        <GlassCard>
          <h3 style={{ marginTop: 0 }}>Severity Mix</h3>
          <div style={{ height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={severityBars}>
                <XAxis dataKey="level" tick={{ fill: "#d1c4f7" }} />
                <YAxis tick={{ fill: "#d1c4f7" }} />
                <Tooltip contentStyle={{ background: "#0f1326", border: "1px solid var(--border)", borderRadius: 12 }} />
                <Bar dataKey="count" fill="#7C3AED" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>
      </div>

      <DataTable
        rows={(depts.data?.departments || []).map((d, idx) => ({ id: idx, ...d }))}
        columns={[
          { key: "name", header: "Department", render: (r) => r.name },
          { key: "employees", header: "Employees", render: (r) => r.employees },
          { key: "score", header: "Avg ITS", render: (r) => Number(r.avgThreatScore || 0).toFixed(3) },
          { key: "alerts", header: "Active Alerts", render: (r) => r.activeAlerts || 0 },
        ]}
      />
    </div>
  );
}
