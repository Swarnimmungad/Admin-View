import {
  Clock,
  Monitor,
  AlertTriangle,
  Shield,
  Camera,
  User,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Employee {
  id: string;
  employeeId?: string; // For backend compatibility
  name: string;
  department: string;
  itsScore: number; // 0-1 range
  status: "online" | "offline" | "away";
  lastActivity: string;
  riskLevel: "low" | "medium" | "high" | "critical";
  suspiciousEvents: number;
  avatar?: string;
}

interface EmployeeCardProps {
  employee: Employee;
  onClick?: (employee: Employee) => void; // For profile view
  onBlock?: (employeeId: string) => void;
  onPauseMonitoring?: (employeeId: string) => void;
  onViewScreenshots?: (employee: Employee) => void; // For screenshots
  isBlocked?: boolean;
}

export function EmployeeCard({
  employee,
  onClick,
  onBlock,
  onPauseMonitoring,
  onViewScreenshots,
  isBlocked = false,
}: EmployeeCardProps) {
  // Convert 0-1 score to threat levels and colors
  const getThreatColor = (score: number) => {
    if (score >= 0.8) return "threat-critical";
    if (score >= 0.6) return "threat-high";
    if (score >= 0.4) return "threat-medium";
    return "threat-low";
  };

  const getThreatBgColor = (score: number) => {
    if (score >= 0.8) return "bg-red-600";
    if (score >= 0.6) return "bg-orange-600";
    if (score >= 0.4) return "bg-yellow-600";
    return "bg-sky-600";
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "online":
        return "bg-sky-500";
      case "away":
        return "bg-yellow-500";
      case "offline":
        return "bg-gray-500";
      default:
        return "bg-gray-500";
    }
  };

  const getRiskBadgeVariant = (score: number) => {
    if (score >= 0.8) return "destructive";
    if (score >= 0.6) return "secondary";
    if (score >= 0.4) return "outline";
    return "outline";
  };

  return (
    <Card
      className={cn(
        "p-4 hover:shadow-lg transition-all duration-300 cursor-pointer bg-gray-800 border-gray-700 text-white",
        isBlocked && "border-red-500 bg-red-900/20",
        "hover:bg-gray-700/50"
      )}
      onClick={() => onClick?.(employee)}
    >
      {/* Header Section */}
      <div className="flex items-start justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="relative">
            <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center">
              <span className="text-sm font-bold text-white">
                {employee.name
                  .split(" ")
                  .map((n) => n[0])
                  .join("")
                  .toUpperCase()}
              </span>
            </div>
            {/* Status Indicator */}
            <div
              className={cn(
                "absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-gray-800",
                getStatusColor(employee.status)
              )}
            />
          </div>
          <div>
            <h3 className="font-semibold text-lg text-white">
              {employee.name}
            </h3>
            <p className="text-sm text-gray-400">{employee.department}</p>
          </div>
        </div>

        {isBlocked && (
          <Badge variant="destructive" className="text-xs bg-red-600">
            <Shield className="h-3 w-3 mr-1" />
            BLOCKED
          </Badge>
        )}
      </div>

      {/* Metrics Section */}
      <div className="space-y-3">
        {/* ITS Score Display - Enhanced */}
        <div className="flex items-center justify-between p-3 bg-gray-700/50 rounded-lg">
          <span className="text-sm font-medium text-gray-300">
            ITS Threat Score
          </span>
          <div className="flex items-center gap-2">
            <div
              className={cn(
                "px-3 py-1 rounded-full text-white text-sm font-bold shadow-lg",
                getThreatBgColor(employee.itsScore)
              )}
            >
              {employee.itsScore.toFixed(3)}
            </div>
            <Badge
              variant={getRiskBadgeVariant(employee.itsScore)}
              className={cn(
                "text-xs font-medium",
                employee.itsScore >= 0.8 && "bg-red-600 text-white",
                employee.itsScore >= 0.6 &&
                  employee.itsScore < 0.8 &&
                  "bg-orange-600 text-white",
                employee.itsScore >= 0.4 &&
                  employee.itsScore < 0.6 &&
                  "bg-yellow-600 text-black",
                employee.itsScore < 0.4 && "bg-sky-600 text-white"
              )}
            >
              {employee.riskLevel.toUpperCase()}
            </Badge>
          </div>
        </div>

        {/* Activity Info */}
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-gray-400" />
            <span className="text-gray-400">Last Activity</span>
          </div>
          <span className="text-white font-medium">
            {employee.lastActivity}
          </span>
        </div>

        {/* Suspicious Events */}
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-orange-500" />
            <span className="text-gray-400">Risk Events</span>
          </div>
          <span
            className={cn(
              "font-medium",
              employee.suspiciousEvents > 0
                ? "text-orange-400"
                : "text-sky-400"
            )}
          >
            {employee.suspiciousEvents}
          </span>
        </div>

        {/* Status */}
        <div className="flex items-center justify-between text-sm">
          <div className="flex items-center gap-2">
            <Monitor className="h-4 w-4 text-gray-400" />
            <span className="text-gray-400">Monitor Status</span>
          </div>
          <Badge
            className={cn(
              "text-xs",
              employee.status === "online"
                ? "bg-sky-600 text-white"
                : employee.status === "away"
                ? "bg-yellow-600 text-black"
                : "bg-gray-600 text-white"
            )}
          >
            {employee.status.toUpperCase()}
          </Badge>
        </div>
      </div>

      {/* Action Buttons Section */}
      <div className="mt-4 pt-4 border-t border-gray-600 space-y-3">
        {/* Primary Actions - Profile & Screenshots */}
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              onClick?.(employee);
            }}
            className="flex-1 border-blue-600 text-blue-300 hover:bg-blue-700 hover:text-white transition-colors"
          >
            <User className="h-4 w-4 mr-2" />
            Profile
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              onViewScreenshots?.(employee);
            }}
            className="flex-1 border-purple-600 text-purple-300 hover:bg-purple-700 hover:text-white transition-colors"
          >
            <Camera className="h-4 w-4 mr-2" />
            Screenshots
          </Button>
        </div>

        {/* Secondary Actions - Control */}
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              onPauseMonitoring?.(employee.id);
            }}
            className="flex-1 border-gray-600 text-gray-300 hover:bg-gray-600 hover:text-white transition-colors"
          >
            <Monitor className="h-4 w-4 mr-2" />
            Pause
          </Button>

          <Button
            size="sm"
            variant={employee.itsScore >= 0.7 ? "destructive" : "outline"}
            onClick={(e) => {
              e.stopPropagation();
              onBlock?.(employee.id);
            }}
            className={cn(
              "flex-1 transition-colors",
              employee.itsScore >= 0.7
                ? "bg-red-600 hover:bg-red-700 text-white"
                : "border-red-600 text-red-300 hover:bg-red-700 hover:text-white"
            )}
            disabled={isBlocked}
          >
            <Shield className="h-4 w-4 mr-2" />
            {isBlocked ? "Blocked" : "Block"}
          </Button>
        </div>
      </div>

      {/* Risk Indicator Bar */}
      <div className="mt-3 pt-3 border-t border-gray-600">
        <div className="flex items-center justify-between text-xs text-gray-400 mb-1">
          <span>Threat Level</span>
          <span>{(employee.itsScore * 100).toFixed(1)}%</span>
        </div>
        <div className="w-full bg-gray-600 rounded-full h-2">
          <div
            className={cn(
              "h-2 rounded-full transition-all duration-500",
              getThreatBgColor(employee.itsScore)
            )}
            style={{ width: `${Math.max(employee.itsScore * 100, 5)}%` }}
          />
        </div>
      </div>
    </Card>
  );
}
