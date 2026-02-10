import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertTriangle,
  Shield,
  Clock,
  CheckCircle,
  X,
  Trash2,
  Filter,
} from "lucide-react";
import { threatGuardAPI } from "@/services/api";
import { useToast } from "@/hooks/use-toast";

interface Alert {
  _id: string;
  employeeId: string;
  employeeName?: string;
  type: string;
  severity: "low" | "medium" | "high" | "critical";
  message: string;
  timestamp: string;
  detectedAt: string;
  status: "new" | "pending" | "acknowledged" | "resolved" | "investigating";
  itsScore?: number;
  acknowledged?: boolean;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
}

type AlertStatus = "all" | "pending" | "acknowledged" | "resolved";

export function AlertsPanel() {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [filteredAlerts, setFilteredAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedAlerts, setSelectedAlerts] = useState<string[]>([]);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<AlertStatus>("all");
  const { toast } = useToast();

  useEffect(() => {
    fetchAllAlerts();
  }, []);

  useEffect(() => {
    applyStatusFilter();
  }, [alerts, statusFilter]);

  const fetchAllAlerts = async () => {
    try {
      setLoading(true);
      // ✅ FETCH ALL ALERTS (not just pending)
      const response = await threatGuardAPI.getAlerts({
        limit: 100, // Get more alerts
        page: 1,
      });

      if (response.success && response.alerts) {
        setAlerts(response.alerts);
        // Count by status
        const statusCounts = response.alerts.reduce((acc, alert) => {
          const status = alert.status || "new";
          acc[status] = (acc[status] || 0) + 1;
          return acc;
        }, {} as Record<string, number>);
      }
    } catch (error) {
      console.error("❌ Failed to fetch alerts:", error);
      toast({
        title: "Error",
        description: "Failed to load alerts",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const applyStatusFilter = () => {
    let filtered = alerts;

    switch (statusFilter) {
      case "pending":
        filtered = alerts.filter((alert) =>
          ["new", "pending", "investigating"].includes(alert.status)
        );
        break;
      case "acknowledged":
        filtered = alerts.filter((alert) => alert.status === "acknowledged");
        break;
      case "resolved":
        filtered = alerts.filter((alert) => alert.status === "resolved");
        break;
      case "all":
      default:
        filtered = alerts;
        break;
    }

    setFilteredAlerts(filtered);
    setSelectedAlerts([]); // Clear selections when filter changes
  };

  // ✅ ACKNOWLEDGE SINGLE ALERT
  const handleAcknowledgeAlert = async (alertId: string) => {
    try {
      const response = await threatGuardAPI.acknowledgeAlert(alertId);

      if (response.success) {
        // Update alert status in local state
        setAlerts((prev) =>
          prev.map((alert) =>
            alert._id === alertId
              ? {
                  ...alert,
                  status: "acknowledged",
                  acknowledged: true,
                  acknowledgedAt: new Date().toISOString(),
                }
              : alert
          )
        );

        toast({
          title: "✅ Alert Acknowledged",
          description: "Alert has been acknowledged",
          variant: "default",
        });
      }
    } catch (error) {
      console.error("❌ Acknowledge failed:", error);
      toast({
        title: "Error",
        description: "Failed to acknowledge alert",
        variant: "destructive",
      });
    }
  };

  // ✅ BULK ACKNOWLEDGE SELECTED ALERTS
  const handleBulkAcknowledge = async () => {
    if (selectedAlerts.length === 0) {
      toast({
        title: "No Selection",
        description: "Please select alerts to acknowledge",
        variant: "destructive",
      });
      return;
    }

    setBulkLoading(true);
    try {
      const promises = selectedAlerts.map((alertId) =>
        threatGuardAPI.acknowledgeAlert(alertId)
      );

      await Promise.all(promises);

      // Update alerts status in local state
      setAlerts((prev) =>
        prev.map((alert) =>
          selectedAlerts.includes(alert._id)
            ? {
                ...alert,
                status: "acknowledged",
                acknowledged: true,
                acknowledgedAt: new Date().toISOString(),
              }
            : alert
        )
      );

      setSelectedAlerts([]);

      toast({
        title: "✅ Bulk Acknowledge Complete",
        description: `${selectedAlerts.length} alerts acknowledged`,
        variant: "default",
      });
    } catch (error) {
      console.error("❌ Bulk acknowledge failed:", error);
      toast({
        title: "Error",
        description: "Failed to acknowledge some alerts",
        variant: "destructive",
      });
    } finally {
      setBulkLoading(false);
    }
  };

  // ✅ ACKNOWLEDGE ALL PENDING ALERTS
  const handleAcknowledgeAll = async () => {
    const pendingAlerts = alerts.filter((alert) =>
      ["new", "pending", "investigating"].includes(alert.status)
    );

    if (pendingAlerts.length === 0) {
      toast({
        title: "No Pending Alerts",
        description: "No pending alerts to acknowledge",
        variant: "default",
      });
      return;
    }

    setBulkLoading(true);
    try {
      const promises = pendingAlerts.map((alert) =>
        threatGuardAPI.acknowledgeAlert(alert._id)
      );

      await Promise.all(promises);

      // Update all pending alerts to acknowledged
      setAlerts((prev) =>
        prev.map((alert) =>
          ["new", "pending", "investigating"].includes(alert.status)
            ? {
                ...alert,
                status: "acknowledged",
                acknowledged: true,
                acknowledgedAt: new Date().toISOString(),
              }
            : alert
        )
      );

      setSelectedAlerts([]);

      toast({
        title: "✅ All Pending Alerts Acknowledged",
        description: `All ${pendingAlerts.length} pending alerts have been acknowledged`,
        variant: "default",
      });
    } catch (error) {
      console.error("❌ Acknowledge all failed:", error);
      toast({
        title: "Error",
        description: "Failed to acknowledge all alerts",
        variant: "destructive",
      });
    } finally {
      setBulkLoading(false);
    }
  };

  const toggleAlertSelection = (alertId: string) => {
    setSelectedAlerts((prev) =>
      prev.includes(alertId)
        ? prev.filter((id) => id !== alertId)
        : [...prev, alertId]
    );
  };

  const toggleSelectAll = () => {
    setSelectedAlerts(
      selectedAlerts.length === filteredAlerts.length
        ? []
        : filteredAlerts.map((alert) => alert._id)
    );
  };

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case "critical":
        return "bg-red-900/30 text-red-400 border-red-800/50";
      case "high":
        return "bg-orange-900/30 text-orange-400 border-orange-800/50";
      case "medium":
        return "bg-yellow-900/30 text-yellow-400 border-yellow-800/50";
      case "low":
        return "bg-blue-900/30 text-blue-400 border-blue-800/50";
      default:
        return "bg-slate-700/50 text-slate-400 border-slate-600";
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "new":
      case "pending":
        return "bg-red-900/30 text-red-400";
      case "acknowledged":
        return "bg-blue-900/30 text-blue-400";
      case "resolved":
        return "bg-sky-900/30 text-sky-400";
      case "investigating":
        return "bg-yellow-900/30 text-yellow-400";
      default:
        return "bg-slate-700/50 text-slate-400";
    }
  };

  // ✅ CALCULATE COUNTS
  const pendingCount = alerts.filter((alert) =>
    ["new", "pending", "investigating"].includes(alert.status)
  ).length;
  const acknowledgedCount = alerts.filter(
    (alert) => alert.status === "acknowledged"
  ).length;
  const resolvedCount = alerts.filter(
    (alert) => alert.status === "resolved"
  ).length;

  if (loading) {
    return (
      <Card className="p-6 bg-slate-800/50 border-slate-700">
        <div className="h-96 flex items-center justify-center">
          <div className="text-center">
            <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-500 mb-2"></div>
            <div className="text-sm text-slate-400">Loading all alerts...</div>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-6 bg-slate-800/50 border-slate-700">
      {/* Header with Status Filters */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-red-400" />
          <h3 className="text-lg font-semibold text-white">Security Alerts</h3>
          <Badge
            variant="outline"
            className="ml-2 bg-slate-700/50 text-slate-300 border-slate-600"
          >
            {alerts.length} Total
          </Badge>
        </div>

        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-slate-400" />
          <div className="flex gap-1">
            {/* ✅ STATUS FILTER BUTTONS */}
            <Button
              size="sm"
              variant={statusFilter === "all" ? "default" : "outline"}
              onClick={() => setStatusFilter("all")}
              className="text-xs h-7"
            >
              All ({alerts.length})
            </Button>
            <Button
              size="sm"
              variant={statusFilter === "pending" ? "destructive" : "outline"}
              onClick={() => setStatusFilter("pending")}
              className="text-xs h-7"
            >
              Pending ({pendingCount})
            </Button>
            <Button
              size="sm"
              variant={statusFilter === "acknowledged" ? "default" : "outline"}
              onClick={() => setStatusFilter("acknowledged")}
              className="text-xs h-7 bg-blue-600 hover:bg-blue-700"
            >
              Acknowledged ({acknowledgedCount})
            </Button>
            <Button
              size="sm"
              variant={statusFilter === "resolved" ? "default" : "outline"}
              onClick={() => setStatusFilter("resolved")}
              className="text-xs h-7 bg-sky-600 hover:bg-sky-700"
            >
              Resolved ({resolvedCount})
            </Button>
          </div>
        </div>
      </div>

      {/* ✅ BULK ACTION BUTTONS */}
      {statusFilter === "pending" && filteredAlerts.length > 0 && (
        <div className="flex items-center justify-between mb-4 p-3 bg-slate-700/30 rounded-lg">
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={toggleSelectAll}
              className="text-xs bg-slate-700/50 border-slate-600 text-slate-300 hover:bg-slate-600"
            >
              {selectedAlerts.length === filteredAlerts.length
                ? "Deselect All"
                : "Select All"}
            </Button>

            {selectedAlerts.length > 0 && (
              <Button
                size="sm"
                onClick={handleBulkAcknowledge}
                disabled={bulkLoading}
                className="text-xs bg-blue-600 hover:bg-blue-700"
              >
                <CheckCircle className="w-3 h-3 mr-1" />
                Acknowledge ({selectedAlerts.length})
              </Button>
            )}
          </div>

          <Button
            size="sm"
            onClick={handleAcknowledgeAll}
            disabled={bulkLoading}
            className="text-xs bg-red-600 hover:bg-red-700"
          >
            <Trash2 className="w-3 h-3 mr-1" />
            {bulkLoading
              ? "Processing..."
              : `Acknowledge All (${filteredAlerts.length})`}
          </Button>
        </div>
      )}

      {/* Alerts List */}
      <div className="space-y-3 max-h-[500px] overflow-y-auto">
        {filteredAlerts.length === 0 ? (
          <div className="text-center py-12">
            <Shield className="w-12 h-12 text-sky-500 mx-auto mb-3" />
            <div className="text-lg font-medium text-white mb-1">
              {statusFilter === "pending"
                ? "All Clear!"
                : `No ${statusFilter} alerts`}
            </div>
            <div className="text-sm text-slate-400">
              {statusFilter === "pending"
                ? "No pending security alerts"
                : `No alerts with ${statusFilter} status`}
            </div>
          </div>
        ) : (
          filteredAlerts.map((alert) => (
            <div
              key={alert._id}
              className={`flex items-start gap-3 p-4 rounded-lg border transition-colors ${
                selectedAlerts.includes(alert._id)
                  ? "bg-blue-900/20 border-blue-700/50"
                  : "bg-slate-700/30 border-slate-600/50 hover:bg-slate-700/50"
              }`}
            >
              {/* ✅ SELECTION CHECKBOX (only for pending alerts) */}
              {statusFilter === "pending" && (
                <input
                  type="checkbox"
                  checked={selectedAlerts.includes(alert._id)}
                  onChange={() => toggleAlertSelection(alert._id)}
                  className="mt-1 w-4 h-4 text-blue-600 bg-slate-700 border-slate-500 rounded focus:ring-blue-500"
                />
              )}

              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <Badge
                        className={`text-xs px-2 py-1 ${getSeverityColor(
                          alert.severity
                        )}`}
                      >
                        {alert.severity.toUpperCase()}
                      </Badge>
                      <Badge
                        className={`text-xs px-2 py-1 ${getStatusColor(
                          alert.status
                        )}`}
                      >
                        {alert.status.toUpperCase()}
                      </Badge>
                      {alert.type === "high-its-score" && (
                        <Badge
                          variant="secondary"
                          className="text-xs bg-orange-900/30 text-orange-400"
                        >
                          HIGH-ITS-SCORE
                        </Badge>
                      )}
                    </div>

                    <div className="text-sm text-white font-medium mb-1">
                      Employee {alert.employeeName || alert.employeeId}
                    </div>

                    <div className="text-sm text-slate-300 mb-2">
                      {alert.message}
                    </div>

                    <div className="flex items-center gap-4 text-xs text-slate-400">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(
                          alert.detectedAt || alert.timestamp
                        ).toLocaleString()}
                      </span>
                      {alert.itsScore && (
                        <span className="text-orange-400 font-mono">
                          ITS: {alert.itsScore.toFixed(4)}
                        </span>
                      )}
                      {alert.acknowledgedAt && (
                        <span className="text-blue-400">
                          Acknowledged:{" "}
                          {new Date(alert.acknowledgedAt).toLocaleString()}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* ✅ INDIVIDUAL ACKNOWLEDGE BUTTON (only for pending) */}
                  {["new", "pending", "investigating"].includes(
                    alert.status
                  ) && (
                    <Button
                      size="sm"
                      onClick={() => handleAcknowledgeAlert(alert._id)}
                      className="ml-3 bg-blue-600 hover:bg-blue-700 text-white"
                    >
                      <CheckCircle className="w-3 h-3 mr-1" />
                      Acknowledge
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Summary Footer */}
      {filteredAlerts.length > 0 && (
        <div className="mt-6 pt-4 border-t border-slate-600 text-xs text-slate-400 text-center">
          Showing {filteredAlerts.length} of {alerts.length} alerts
          {statusFilter !== "all" && ` (filtered by ${statusFilter})`}
        </div>
      )}
    </Card>
  );
}

export default AlertsPanel;
