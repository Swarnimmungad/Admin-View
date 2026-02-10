import { useState } from "react";
import {
  Search,
  Filter,
  Download,
  AlertTriangle,
  Clock,
  User,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface EventLog {
  id: string;
  timestamp: string;
  employee: string;
  eventType:
    | "app_usage"
    | "file_access"
    | "clipboard"
    | "usb_activity"
    | "suspicious_sequence"
    | "behavioral_analysis";
  description: string;
  riskLevel: "low" | "medium" | "high" | "critical";
  details: string;
}

interface EventLogsTableProps {
  events: EventLog[];
  onEventClick?: (event: EventLog) => void;
}

export function EventLogsTable({ events, onEventClick }: EventLogsTableProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [filterType, setFilterType] = useState("all");
  const [filterRisk, setFilterRisk] = useState("all");

  // Filter events based on search and filters
  const filteredEvents = events.filter((event) => {
    const matchesSearch =
      event.employee.toLowerCase().includes(searchTerm.toLowerCase()) ||
      event.description.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesType = filterType === "all" || event.eventType === filterType;
    const matchesRisk = filterRisk === "all" || event.riskLevel === filterRisk;

    return matchesSearch && matchesType && matchesRisk;
  });

  const getRiskColor = (riskLevel: string) => {
    switch (riskLevel) {
      case "critical":
        return "text-red-600 bg-red-50 border-red-200";
      case "high":
        return "text-orange-600 bg-orange-50 border-orange-200";
      case "medium":
        return "text-yellow-600 bg-yellow-50 border-yellow-200";
      case "low":
        return "text-sky-600 bg-sky-50 border-sky-200";
      default:
        return "text-gray-600 bg-gray-50 border-gray-200";
    }
  };

  const getRiskIcon = (riskLevel: string) => {
    switch (riskLevel) {
      case "critical":
      case "high":
        return <AlertTriangle className="h-4 w-4" />;
      default:
        return <User className="h-4 w-4" />;
    }
  };

  const getEventTypeIcon = (eventType: string) => {
    switch (eventType) {
      case "suspicious_sequence":
        return <AlertTriangle className="h-4 w-4 text-red-500" />;
      case "behavioral_analysis":
        return <User className="h-4 w-4 text-blue-500" />;
      default:
        return <Clock className="h-4 w-4 text-gray-500" />;
    }
  };

  const formatEventType = (eventType: string) => {
    return eventType.replace(/_/g, " ").toUpperCase();
  };

  const exportEvents = () => {
    const csvContent = [
      ["Timestamp", "Employee", "Event Type", "Risk Level", "Description"].join(
        ","
      ),
      ...filteredEvents.map((event) =>
        [
          event.timestamp,
          event.employee,
          formatEventType(event.eventType),
          event.riskLevel.toUpperCase(),
          `"${event.description}"`,
        ].join(",")
      ),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `event-logs-${new Date().toISOString().split("T")[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">Event Logs</h2>
          <p className="text-muted-foreground">
            {filteredEvents.length} events found
          </p>
        </div>
        <Button onClick={exportEvents} variant="outline">
          <Download className="h-4 w-4 mr-2" />
          Export
        </Button>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="flex gap-4">
          <div className="flex-1">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search events..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>
          </div>
          <Select value={filterType} onValueChange={setFilterType}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder="Event Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              <SelectItem value="behavioral_analysis">
                Behavioral Analysis
              </SelectItem>
              <SelectItem value="suspicious_sequence">
                Suspicious Activity
              </SelectItem>
              <SelectItem value="file_access">File Access</SelectItem>
              <SelectItem value="app_usage">App Usage</SelectItem>
            </SelectContent>
          </Select>
          <Select value={filterRisk} onValueChange={setFilterRisk}>
            <SelectTrigger className="w-32">
              <SelectValue placeholder="Risk Level" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Levels</SelectItem>
              <SelectItem value="critical">Critical</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="low">Low</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Card>

      {/* Events Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-muted/50">
              <tr>
                <th className="text-left p-4 font-medium">Time</th>
                <th className="text-left p-4 font-medium">Employee</th>
                <th className="text-left p-4 font-medium">Event</th>
                <th className="text-left p-4 font-medium">Risk</th>
                <th className="text-left p-4 font-medium">Description</th>
              </tr>
            </thead>
            <tbody>
              {filteredEvents.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="text-center p-8 text-muted-foreground"
                  >
                    No events found matching the criteria
                  </td>
                </tr>
              ) : (
                filteredEvents.map((event) => (
                  <tr
                    key={event.id}
                    className={cn(
                      "border-t hover:bg-muted/30 cursor-pointer transition-colors",
                      event.riskLevel === "critical" &&
                        "bg-red-50/50 hover:bg-red-50",
                      event.riskLevel === "high" &&
                        "bg-orange-50/50 hover:bg-orange-50"
                    )}
                    onClick={() => onEventClick?.(event)}
                  >
                    <td className="p-4">
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm">{event.timestamp}</span>
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center">
                          <span className="text-xs font-semibold">
                            {event.employee
                              .split(" ")
                              .map((n) => n[0])
                              .join("")
                              .toUpperCase()}
                          </span>
                        </div>
                        <span className="font-medium">{event.employee}</span>
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="flex items-center gap-2">
                        {getEventTypeIcon(event.eventType)}
                        <Badge variant="outline" className="text-xs">
                          {formatEventType(event.eventType)}
                        </Badge>
                      </div>
                    </td>
                    <td className="p-4">
                      <Badge
                        className={cn("text-xs", getRiskColor(event.riskLevel))}
                      >
                        <div className="flex items-center gap-1">
                          {getRiskIcon(event.riskLevel)}
                          {event.riskLevel.toUpperCase()}
                        </div>
                      </Badge>
                    </td>
                    <td className="p-4">
                      <p className="text-sm text-muted-foreground line-clamp-2">
                        {event.description}
                      </p>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
