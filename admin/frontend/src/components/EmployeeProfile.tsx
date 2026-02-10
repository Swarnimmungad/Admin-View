import { useState, useEffect } from "react";
import {
  ArrowLeft,
  Clock,
  Shield,
  Activity,
  Camera,
  FileText,
  Mouse,
  Keyboard,
  Monitor,
  AlertTriangle,
  Wifi,
  Download,
  MapPin,
  Globe,
  Smartphone,
  Settings,
  TrendingUp,
  TrendingDown,
  Eye,
  Database,
  Calendar,
  BarChart3,
  Users,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { threatGuardAPI } from "@/services/api";
import { useToast } from "@/hooks/use-toast";
import {
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

interface Employee {
  employeeId: string;
  name: string;
  email: string;
  department: string;
  position: string;
  status: string;
  riskLevel: string;
  itsScore: any;
  lastActivity: string;
  workSchedule: any;
  monitoringSettings: any;
  personalInfo: any;
  preferences: any;
  statistics: any;
  isActive: boolean;
}

interface FullTrackingData {
  _id: string;
  employeeId: string;
  sessionId: string;
  timestamp: string;
  keystrokeDynamics: any;
  mouseMovement: any;
  fileSystemActivity: any;
  externalDeviceActivity: any;
  visualMonitoring: any;
  cameraIntegration: any;
  sessionData: any;
  systemUsage: any;
  itsScore: any;
  context: any;
  processed: boolean;
  dataQuality: any;
  mlResults: any;
}

interface EmployeeProfileProps {
  employeeId: string;
  onBack: () => void;
}

export function EmployeeProfile({ employeeId, onBack }: EmployeeProfileProps) {
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [trackingData, setTrackingData] = useState<FullTrackingData[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("overview");
  const { toast } = useToast();

  useEffect(() => {
    if (employeeId) {
      fetchEmployeeData();
      fetchTrackingData();
    }
  }, [employeeId]);

  const fetchEmployeeData = async () => {
    try {
      const response = await threatGuardAPI.getEmployeeDetails(employeeId);
      if (response.success && response.employee) {
        setEmployee(response.employee);
      } else {
        toast({
          title: "Error",
          description: "Failed to load employee details",
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Failed to fetch employee data:", error);
      toast({
        title: "Error",
        description: "Failed to load employee details",
        variant: "destructive",
      });
    }
  };

  const fetchTrackingData = async () => {
    try {
      setLoading(true);
      const response = await threatGuardAPI.getEmployeeTrackingData(
        employeeId,
        50
      );
      if (response.success && response.data) {
        setTrackingData(response.data);
      }
    } catch (error) {
      console.error("Failed to fetch tracking data:", error);
      toast({
        title: "Error",
        description: "Failed to load tracking data",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const formatTimestamp = (timestamp: string) => {
    return new Date(timestamp).toLocaleString();
  };

  const scoreTimeline = trackingData
    .slice()
    .reverse()
    .map((record) => ({
      time: new Date(record.timestamp).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      score: Number(record.itsScore?.value || 0),
    }));

  const getThreatColor = (score: number) => {
    if (score >= 0.8) return "text-red-500";
    if (score >= 0.6) return "text-amber-400";
    if (score >= 0.4) return "text-sky-400";
    return "text-blue-400";
  };

  const getRiskBadge = (riskLevel: string) => {
    switch (riskLevel) {
      case "critical":
        return <Badge className="bg-red-600 text-white">CRITICAL</Badge>;
      case "high":
        return <Badge className="bg-orange-600 text-white">HIGH</Badge>;
      case "medium":
        return <Badge className="bg-amber-600 text-white">MEDIUM</Badge>;
      case "low":
        return <Badge className="bg-blue-600 text-white">LOW</Badge>;
      default:
        return <Badge variant="outline">UNKNOWN</Badge>;
    }
  };

  if (!employee) {
    return (
      <div className="min-h-screen bg-gray-900 flex items-center justify-center">
        <div className="text-white">Loading employee profile...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-900 text-white p-6">
      {/* Header */}
      <div className="flex items-center gap-4 mb-6">
        <Button
          variant="outline"
          size="sm"
          onClick={onBack}
          className="border-gray-600 text-gray-300 hover:bg-gray-800"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Employees
        </Button>
        <h1 className="text-2xl font-bold">Employee Profile</h1>
      </div>

      {/* Employee Summary Card */}
      <Card className="p-6 mb-6 bg-gray-800 border-gray-700">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-blue-600 flex items-center justify-center">
              <span className="text-xl font-bold text-white">
                {employee.name
                  .split(" ")
                  .map((n) => n[0])
                  .join("")
                  .toUpperCase()}
              </span>
            </div>
            <div>
              <h2 className="text-xl font-bold text-white">{employee.name}</h2>
              <p className="text-gray-400">{employee.email}</p>
              <p className="text-gray-400">
                {employee.position} • {employee.department}
              </p>
              <div className="flex items-center gap-2 mt-2">
                <Badge
                  className={`${
                    employee.status === "active"
                      ? "bg-blue-600"
                      : "bg-gray-600"
                  } text-white`}
                >
                  {employee.status.toUpperCase()}
                </Badge>
                {getRiskBadge(employee.riskLevel)}
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-sm text-gray-400">Current ITS Score</div>
            <div
              className={`text-3xl font-bold ${getThreatColor(
                employee.itsScore?.current || 0
              )}`}
            >
              {(employee.itsScore?.current || 0).toFixed(3)}
            </div>
            <div className="text-sm text-gray-400">
              Last Activity: {formatTimestamp(employee.lastActivity)}
            </div>
          </div>
        </div>
      </Card>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="bg-gray-800 border-gray-700">
          <TabsTrigger
            value="overview"
            className="text-gray-300 data-[state=active]:text-white"
          >
            Overview
          </TabsTrigger>
          <TabsTrigger
            value="tracking"
            className="text-gray-300 data-[state=active]:text-white"
          >
            Full Tracking Data
          </TabsTrigger>
          <TabsTrigger
            value="events"
            className="text-gray-300 data-[state=active]:text-white"
          >
            Events & Logs
          </TabsTrigger>
          <TabsTrigger
            value="sessions"
            className="text-gray-300 data-[state=active]:text-white"
          >
            Sessions
          </TabsTrigger>
        </TabsList>

        {/* Overview Tab */}
        <TabsContent value="overview" className="space-y-6">
          <Card className="p-6 bg-gray-800 border-gray-700">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-semibold text-white">
                ITS Score Trend
              </h3>
              <Badge className="bg-blue-600 text-white">
                {scoreTimeline.length} points
              </Badge>
            </div>
            <div className="h-56">
              {scoreTimeline.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={scoreTimeline}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                    <XAxis dataKey="time" stroke="#94a3b8" />
                    <YAxis
                      domain={[0, 1]}
                      ticks={[0, 0.25, 0.5, 0.75, 1]}
                      stroke="#94a3b8"
                    />
                    <Tooltip
                      contentStyle={{
                        background: "#0f172a",
                        border: "1px solid #334155",
                        borderRadius: "8px",
                        color: "#e2e8f0",
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="score"
                      stroke="#38bdf8"
                      strokeWidth={2.5}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-sm text-slate-400">
                  No ITS history yet
                </div>
              )}
            </div>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {/* Statistics */}
            <Card className="p-6 bg-gray-800 border-gray-700">
              <h3 className="text-lg font-semibold text-white mb-4">
                Statistics
              </h3>
              <div className="space-y-3">
                <div className="flex justify-between">
                  <span className="text-gray-400">Total Sessions</span>
                  <span className="text-white">
                    {employee.statistics?.totalSessions || 0}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Total Screenshots</span>
                  <span className="text-white">
                    {employee.statistics?.totalScreenshots || 0}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Avg Session Duration</span>
                  <span className="text-white">
                    {Math.round(
                      employee.statistics?.averageSessionDuration || 0
                    )}{" "}
                    min
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Login Count</span>
                  <span className="text-white">
                    {employee.statistics?.loginCount || 0}
                  </span>
                </div>
              </div>
            </Card>

            {/* Work Schedule */}
            <Card className="p-6 bg-gray-800 border-gray-700">
              <h3 className="text-lg font-semibold text-white mb-4">
                Work Schedule
              </h3>
              <div className="space-y-3">
                <div className="flex justify-between">
                  <span className="text-gray-400">Start Time</span>
                  <span className="text-white">
                    {employee.workSchedule?.startTime || "N/A"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">End Time</span>
                  <span className="text-white">
                    {employee.workSchedule?.endTime || "N/A"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Timezone</span>
                  <span className="text-white">
                    {employee.workSchedule?.timezone || "N/A"}
                  </span>
                </div>
                <div className="text-gray-400 text-sm">
                  Work Days:{" "}
                  {employee.workSchedule?.workDays?.join(", ") || "Mon-Fri"}
                </div>
              </div>
            </Card>

            {/* Monitoring Settings */}
            <Card className="p-6 bg-gray-800 border-gray-700">
              <h3 className="text-lg font-semibold text-white mb-4">
                Monitoring Config
              </h3>
              <div className="space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-gray-400">Camera Enabled</span>
                  <Badge
                    className={
                      employee.monitoringSettings?.cameraEnabled
                        ? "bg-blue-600"
                        : "bg-red-600"
                    }
                  >
                    {employee.monitoringSettings?.cameraEnabled ? "ON" : "OFF"}
                  </Badge>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-400">File Tracking</span>
                  <Badge
                    className={
                      employee.monitoringSettings?.fileTracking
                        ? "bg-blue-600"
                        : "bg-red-600"
                    }
                  >
                    {employee.monitoringSettings?.fileTracking ? "ON" : "OFF"}
                  </Badge>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Screenshot Freq</span>
                  <span className="text-white">
                    {employee.monitoringSettings?.screenshotFrequency || 10}s
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-400">Privacy Mode</span>
                  <Badge
                    className={
                      employee.monitoringSettings?.privacyMode
                        ? "bg-orange-600"
                        : "bg-gray-600"
                    }
                  >
                    {employee.monitoringSettings?.privacyMode ? "ON" : "OFF"}
                  </Badge>
                </div>
              </div>
            </Card>
          </div>
        </TabsContent>

        {/* Full Tracking Data Tab */}
        <TabsContent value="tracking" className="space-y-6">
          <Card className="p-6 bg-gray-800 border-gray-700">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-white">
                FullTrackingParameters Database
              </h3>
              <Badge className="bg-blue-600 text-white">
                {trackingData.length} Records
              </Badge>
            </div>

            {loading ? (
              <div className="text-center py-8 text-gray-400">
                Loading tracking data...
              </div>
            ) : trackingData.length === 0 ? (
              <div className="text-center py-8 text-gray-400">
                No tracking data available
              </div>
            ) : (
              <div className="space-y-4 max-h-96 overflow-y-auto">
                {trackingData.map((record) => (
                  <Card
                    key={record._id}
                    className="p-4 bg-gray-700 border-gray-600"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {/* Basic Info */}
                      <div>
                        <h4 className="font-semibold text-white mb-2">
                          Session Info
                        </h4>
                        <div className="space-y-1 text-sm">
                          <div className="text-gray-400">
                            Session ID:{" "}
                            <span className="text-white">
                              {record.sessionId}
                            </span>
                          </div>
                          <div className="text-gray-400">
                            Timestamp:{" "}
                            <span className="text-white">
                              {formatTimestamp(record.timestamp)}
                            </span>
                          </div>
                          <div className="text-gray-400">
                            Processed:
                            <Badge
                              className={
                                record.processed
                                  ? "bg-blue-600 ml-2"
                                  : "bg-gray-600 ml-2"
                              }
                            >
                              {record.processed ? "YES" : "NO"}
                            </Badge>
                          </div>
                        </div>
                      </div>

                      {/* ITS Score */}
                      <div>
                        <h4 className="font-semibold text-white mb-2">
                          ITS Score
                        </h4>
                        <div className="space-y-1 text-sm">
                          <div className="text-gray-400">
                            Score:
                            <span
                              className={`ml-2 font-bold ${getThreatColor(
                                record.itsScore?.value || 0
                              )}`}
                            >
                              {(record.itsScore?.value || 0).toFixed(3)}
                            </span>
                          </div>
                          <div className="text-gray-400">
                            Risk Level:{" "}
                            {getRiskBadge(record.itsScore?.riskLevel || "low")}
                          </div>
                          <div className="text-gray-400">
                            Confidence:
                            <span className="text-white ml-2">
                              {(
                                (record.itsScore?.confidence || 0) * 100
                              ).toFixed(1)}
                              %
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Context */}
                      <div>
                        <h4 className="font-semibold text-white mb-2">
                          Context
                        </h4>
                        <div className="space-y-1 text-sm">
                          <div className="text-gray-400">
                            Time of Day:{" "}
                            <span className="text-white">
                              {record.context?.timeOfDay || "N/A"}
                            </span>
                          </div>
                          <div className="text-gray-400">
                            Day:{" "}
                            <span className="text-white">
                              {record.context?.dayOfWeek || "N/A"}
                            </span>
                          </div>
                          <div className="text-gray-400">
                            Workload:{" "}
                            <span className="text-white">
                              {record.context?.workload || "N/A"}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Keystroke Dynamics */}
                      {record.keystrokeDynamics && (
                        <div>
                          <h4 className="font-semibold text-white mb-2 flex items-center gap-2">
                            <Keyboard className="h-4 w-4" />
                            Keystroke
                          </h4>
                          <div className="space-y-1 text-sm">
                            <div className="text-gray-400">
                              Speed:{" "}
                              <span className="text-white">
                                {record.keystrokeDynamics.typingSpeed || 0} WPM
                              </span>
                            </div>
                            <div className="text-gray-400">
                              Accuracy:{" "}
                              <span className="text-white">
                                {(
                                  (record.keystrokeDynamics.accuracyRate || 0) *
                                  100
                                ).toFixed(1)}
                                %
                              </span>
                            </div>
                            <div className="text-gray-400">
                              Dwell Time:{" "}
                              <span className="text-white">
                                {record.keystrokeDynamics.dwellTime || 0}ms
                              </span>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Mouse Movement */}
                      {record.mouseMovement && (
                        <div>
                          <h4 className="font-semibold text-white mb-2 flex items-center gap-2">
                            <Mouse className="h-4 w-4" />
                            Mouse
                          </h4>
                          <div className="space-y-1 text-sm">
                            <div className="text-gray-400">
                              Speed:{" "}
                              <span className="text-white">
                                {record.mouseMovement.speed || 0} px/s
                              </span>
                            </div>
                            <div className="text-gray-400">
                              Pattern:{" "}
                              <span className="text-white">
                                {record.mouseMovement.clickPattern || "N/A"}
                              </span>
                            </div>
                            <div className="text-gray-400">
                              Trajectory:{" "}
                              <span className="text-white">
                                {record.mouseMovement.trajectoryPattern ||
                                  "N/A"}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* File System Activity */}
                      {record.fileSystemActivity && (
                        <div>
                          <h4 className="font-semibold text-white mb-2 flex items-center gap-2">
                            <FileText className="h-4 w-4" />
                            File Activity
                          </h4>
                          <div className="space-y-1 text-sm">
                            <div className="text-gray-400">
                              Access Freq:{" "}
                              <span className="text-white">
                                {record.fileSystemActivity.accessFrequency || 0}
                                /hr
                              </span>
                            </div>
                            <div className="text-gray-400">
                              Operations:{" "}
                              <span className="text-white">
                                {record.fileSystemActivity.fileOperations || 0}
                              </span>
                            </div>
                            <div className="text-gray-400">
                              Downloads:{" "}
                              <span className="text-white">
                                {record.fileSystemActivity.downloadActivity
                                  ?.downloadCount || 0}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Risk Factors */}
                    {record.itsScore?.riskFactors &&
                      record.itsScore.riskFactors.length > 0 && (
                        <div className="mt-4 pt-4 border-t border-gray-600">
                          <h4 className="font-semibold text-white mb-2">
                            Risk Factors
                          </h4>
                          <div className="flex flex-wrap gap-2">
                            {record.itsScore.riskFactors.map(
                              (factor: string, index: number) => (
                                <Badge
                                  key={index}
                                  className="bg-red-600 text-white text-xs"
                                >
                                  {factor}
                                </Badge>
                              )
                            )}
                          </div>
                        </div>
                      )}
                  </Card>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>

        {/* Events Tab - Employee-specific events */}
        <TabsContent value="events" className="space-y-6">
          <Card className="p-6 bg-gray-800 border-gray-700">
            <h3 className="text-lg font-semibold text-white mb-4">
              Employee Event Logs
            </h3>
            <div className="space-y-3">
              {trackingData.map((record) => (
                <div
                  key={record._id}
                  className="flex items-center justify-between p-3 bg-gray-700 rounded-lg"
                >
                  <div className="flex items-center gap-3">
                    <Activity className="h-4 w-4 text-blue-400" />
                    <div>
                      <div className="text-white font-medium">
                        Behavioral Analysis
                      </div>
                      <div className="text-sm text-gray-400">
                        {formatTimestamp(record.timestamp)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {getRiskBadge(record.itsScore?.riskLevel || "low")}
                    <span
                      className={`font-bold ${getThreatColor(
                        record.itsScore?.value || 0
                      )}`}
                    >
                      ITS: {(record.itsScore?.value || 0).toFixed(3)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </TabsContent>

        {/* Sessions Tab */}
        <TabsContent value="sessions" className="space-y-6">
          <Card className="p-6 bg-gray-800 border-gray-700">
            <h3 className="text-lg font-semibold text-white mb-4">
              Session History
            </h3>
            <div className="space-y-3">
              {[...new Set(trackingData.map((record) => record.sessionId))].map(
                (sessionId) => {
                  const sessionRecords = trackingData.filter(
                    (record) => record.sessionId === sessionId
                  );
                  const firstRecord = sessionRecords[0];
                  const lastRecord = sessionRecords[sessionRecords.length - 1];
                  const avgScore =
                    sessionRecords.reduce(
                      (sum, record) => sum + (record.itsScore?.value || 0),
                      0
                    ) / sessionRecords.length;

                  return (
                    <div key={sessionId} className="p-4 bg-gray-700 rounded-lg">
                      <div className="flex items-center justify-between mb-2">
                        <div className="text-white font-medium">
                          Session: {sessionId}
                        </div>
                        <Badge className="bg-blue-600 text-white">
                          {sessionRecords.length} Data Points
                        </Badge>
                      </div>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                        <div>
                          <div className="text-gray-400">Started</div>
                          <div className="text-white">
                            {formatTimestamp(firstRecord.timestamp)}
                          </div>
                        </div>
                        <div>
                          <div className="text-gray-400">Last Activity</div>
                          <div className="text-white">
                            {formatTimestamp(lastRecord.timestamp)}
                          </div>
                        </div>
                        <div>
                          <div className="text-gray-400">Avg ITS Score</div>
                          <div
                            className={`font-bold ${getThreatColor(avgScore)}`}
                          >
                            {avgScore.toFixed(3)}
                          </div>
                        </div>
                        <div>
                          <div className="text-gray-400">Duration</div>
                          <div className="text-white">
                            {Math.round(
                              (new Date(lastRecord.timestamp).getTime() -
                                new Date(firstRecord.timestamp).getTime()) /
                                (1000 * 60)
                            )}{" "}
                            min
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                }
              )}
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}


