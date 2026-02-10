import { useState, useEffect } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Card } from "@/components/ui/card";
import { threatGuardAPI } from "@/services/api";

interface ChartDataPoint {
  time: string;
  date: string;
  threatScore: number;
  alerts: number;
  sessions: number;
  dataSource?: "analytics" | "realtime";
  employeeId?: string;
}

export function ThreatChart() {
  const [chartData, setChartData] = useState<ChartDataPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<any>(null);

  useEffect(() => {
    fetchRealChartData();
  }, []);

  const fetchRealChartData = async () => {
    try {
      setLoading(true);
      setError(null);
      // ✅ Get real chart data from analytics
      const response = await threatGuardAPI.getChartData("daily", 30);
      if (response.success && response.data && Array.isArray(response.data)) {
        const realData: ChartDataPoint[] = response.data.map((item: any) => ({
          time: item.time || new Date(item.date).toLocaleDateString(),
          date: item.date,
          threatScore: Number(item.threatScore) || 0,
          alerts: Number(item.alerts) || 0,
          sessions: Number(item.sessions) || 0,
          dataSource: item.dataSource,
          employeeId: item.employeeId,
        }));
        setChartData(realData);
        setSummary(response.summary);

        // Log the actual threat scores being used
      } else {
        throw new Error("No real analytics data available");
      }
    } catch (error) {
      console.error("❌ Failed to fetch real chart data:", error);
      setError(
        error instanceof Error
          ? error.message
          : "Failed to load real chart data"
      );

      // Don't show fallback - show error to encourage fixing backend
      setChartData([]);
    } finally {
      setLoading(false);
    }
  };

  const getYAxisDomain = () => {
    if (!chartData.length) return { threat: [0, 0.1], alerts: [0, 20] };

    const threatScores = chartData.map((d) => d.threatScore);
    const alerts = chartData.map((d) => d.alerts);

    const maxThreat = Math.max(...threatScores);
    const maxAlerts = Math.max(...alerts);

    return {
      threat: [0, Math.max(maxThreat * 1.1, 0.1)],
      alerts: [0, Math.max(maxAlerts * 1.1, 5)],
    };
  };

  const domains = getYAxisDomain();

  if (loading) {
    return (
      <Card className="p-6 bg-slate-800/50 border-slate-700">
        <div className="h-80 flex items-center justify-center">
          <div className="text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500 mx-auto mb-2"></div>
            <div className="text-sm text-slate-400">
              Loading real ITS score data...
            </div>
          </div>
        </div>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="p-6 bg-slate-800/50 border-slate-700">
        <div className="h-80 flex items-center justify-center">
          <div className="text-center">
            <div className="text-red-400 mb-2">⚠️ Real Data Error</div>
            <div className="text-sm text-slate-400 mb-2">{error}</div>
            <div className="text-xs text-slate-500 mb-4">
              Check that ThreatAnalytics collection has data
            </div>
            <button
              onClick={fetchRealChartData}
              className="mt-2 px-4 py-2 bg-blue-600 text-white rounded text-sm hover:bg-blue-700"
            >
              Retry Real Data
            </button>
          </div>
        </div>
      </Card>
    );
  }

  if (!chartData || chartData.length === 0) {
    return (
      <Card className="p-6 bg-slate-800/50 border-slate-700">
        <div className="h-80 flex items-center justify-center">
          <div className="text-center text-slate-400">
            <div className="text-lg mb-2">📊</div>
            <div className="mb-2">No real ITS score data available</div>
            <div className="text-xs text-slate-500 mb-4">
              Run the DataSync service to populate ThreatAnalytics
            </div>
            <button
              onClick={fetchRealChartData}
              className="px-4 py-2 bg-blue-600 text-white rounded text-sm hover:bg-blue-700"
            >
              Check for Real Data
            </button>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-6 bg-slate-800/50 border-slate-700">
      <div className="mb-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-white">
              Real ITS Score Timeline
            </h3>
            <p className="text-sm text-slate-400">
              {chartData.length} real data points • Latest:{" "}
              {chartData[chartData.length - 1]?.time}
            </p>
          </div>
          <div className="text-xs text-slate-500 bg-slate-700/50 px-2 py-1 rounded">
            📡 REAL DATA
          </div>
        </div>

        {summary && (
          <div className="text-xs text-slate-400 mt-2">
            Avg ITS: {summary.avgThreatScore?.toFixed(3)} • Range:{" "}
            {summary.dataRange?.from} → {summary.dataRange?.to}
          </div>
        )}
      </div>

      <div className="h-80">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={chartData}
            margin={{ top: 10, right: 40, left: 20, bottom: 5 }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              stroke="#374151"
              opacity={0.3}
            />
            <XAxis
              dataKey="time"
              stroke="#9ca3af"
              fontSize={11}
              tickMargin={5}
            />
            <YAxis
              yAxisId="threat"
              stroke="#3b82f6"
              fontSize={11}
              domain={domains.threat}
              tickFormatter={(value) => value.toFixed(3)}
            />
            <YAxis
              yAxisId="alerts"
              orientation="right"
              stroke="#f59e0b"
              fontSize={11}
              domain={domains.alerts}
              tickFormatter={(value) => Math.round(value).toString()}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: "#1e293b",
                color: "#fff",
                border: "1px solid #475569",
                borderRadius: "8px",
                fontSize: "12px",
              }}
              formatter={(value: any, name: string) => [
                name === "threatScore"
                  ? `${Number(value).toFixed(4)} (REAL ITS)`
                  : Number(value).toString(),
                name === "threatScore"
                  ? "🎯 Real ITS Score"
                  : name === "alerts"
                  ? "🚨 Alerts"
                  : name,
              ]}
              labelFormatter={(label) => `📅 ${label}`}
              labelStyle={{ color: "#cbd5e1" }}
            />

            {/* ✅ Real ITS Score line */}
            <Line
              yAxisId="threat"
              type="monotone"
              dataKey="threatScore"
              stroke="#3b82f6"
              strokeWidth={3}
              name="Real ITS Score"
              dot={(props: any) => {
                const isRealtime =
                  chartData[props.payload?.index]?.dataSource === "realtime";
                return (
                  <circle
                    cx={props.cx}
                    cy={props.cy}
                    r={isRealtime ? 5 : 4}
                    fill={isRealtime ? "#10b981" : "#3b82f6"}
                    strokeWidth={2}
                    stroke={isRealtime ? "#065f46" : "#1e40af"}
                  />
                );
              }}
              activeDot={{
                r: 7,
                stroke: "#3b82f6",
                strokeWidth: 3,
                fill: "#dbeafe",
              }}
            />

            {/* Alert count line */}
            <Line
              yAxisId="alerts"
              type="monotone"
              dataKey="alerts"
              stroke="#f59e0b"
              strokeWidth={2}
              name="Alerts"
              dot={{ fill: "#f59e0b", strokeWidth: 2, r: 3 }}
              activeDot={{ r: 5, stroke: "#f59e0b", strokeWidth: 2 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-4 text-center">
        <div className="bg-blue-900/30 p-3 rounded-lg border border-blue-800/50">
          <div className="text-xl font-bold text-blue-400">
            {chartData[chartData.length - 1]?.threatScore.toFixed(4) ||
              "0.0000"}
          </div>
          <div className="text-xs text-blue-400 font-medium">
            Latest Real ITS
          </div>
        </div>
        <div className="bg-yellow-900/30 p-3 rounded-lg border border-yellow-800/50">
          <div className="text-xl font-bold text-yellow-400">
            {summary?.totalAlerts ||
              chartData.reduce((sum, item) => sum + item.alerts, 0)}
          </div>
          <div className="text-xs text-yellow-400 font-medium">Real Alerts</div>
        </div>
        <div className="bg-slate-700/50 p-3 rounded-lg border border-slate-600">
          <div className="text-xl font-bold text-slate-300">
            {summary?.totalSessions ||
              chartData.reduce((sum, item) => sum + item.sessions, 0)}
          </div>
          <div className="text-xs text-slate-400 font-medium">Sessions</div>
        </div>
      </div>

      {/* Data source indicators */}
      <div className="mt-3 flex gap-2 text-xs">
        <div className="flex items-center gap-1">
          <div className="w-2 h-2 rounded-full bg-blue-500"></div>
          <span className="text-slate-400">Analytics Data</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-2 h-2 rounded-full bg-sky-500"></div>
          <span className="text-slate-400">Real-time Data</span>
        </div>
      </div>
    </Card>
  );
}

export default ThreatChart;
