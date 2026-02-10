import { useState, useEffect } from "react";
import {
  Camera,
  Eye,
  Calendar,
  Download,
  Filter,
  AlertTriangle,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { threatGuardAPI } from "@/services/api";
import { useToast } from "@/hooks/use-toast";

interface Screenshot {
  id: string;
  timestamp: string;
  sessionId: string | null;
  eventId?: string | null;
  filePath?: string;
  riskScore: number;
  riskLevel?: string;
  redacted?: boolean;
  ocrKeywords?: { word: string; count: number; confidence?: number }[];
  activeWindow?: string;
}

interface ScreenshotMonitorProps {
  employeeId?: string;
}

function ScreenMonitor({ employeeId }: ScreenshotMonitorProps) {
  const [screenshots, setScreenshots] = useState<Screenshot[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [selectedScreenshot, setSelectedScreenshot] =
    useState<Screenshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const { toast } = useToast();
  const adminToken = localStorage.getItem("adminToken") || "";

  useEffect(() => {
    if (employeeId) {
      fetchScreenshots();
    }
  }, [employeeId, selectedDate]);

  const fetchScreenshots = async () => {
    try {
      setLoading(true);
      const response = await threatGuardAPI.getEmployeeScreenshots(
        employeeId!,
        50
      );

      if (response.success) {
        setScreenshots(response.screenshots || []);
      } else {
        toast({
          title: "Error",
          description: "Failed to load screenshots",
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Failed to fetch screenshots:", error);
      toast({
        title: "Error",
        description: "Failed to load screenshots",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const getRiskColor = (riskScore: number) => {
    if (riskScore >= 0.8) return "bg-red-500";
    if (riskScore >= 0.6) return "bg-orange-500";
    if (riskScore >= 0.4) return "bg-yellow-500";
    return "bg-sky-500";
  };

  const getRiskLabel = (riskScore: number) => {
    if (riskScore >= 0.8) return "Critical";
    if (riskScore >= 0.6) return "High";
    if (riskScore >= 0.4) return "Medium";
    return "Low";
  };

  const openScreenshotDialog = (screenshot: Screenshot) => {
    setSelectedScreenshot(screenshot);
    setDialogOpen(true);
  };

  if (!employeeId) {
    return (
      <Card className="p-8 text-center">
        <Camera className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
        <p className="text-muted-foreground">
          Select an employee to view screenshots
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Camera className="h-6 w-6 text-blue-500" />
          <h2 className="text-2xl font-bold">Screenshot Monitor</h2>
          <Badge variant="secondary">{screenshots.length}</Badge>
        </div>

        <div className="flex gap-3">
          <Input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="w-40"
          />
          <Button onClick={fetchScreenshots} variant="outline" size="sm">
            <Filter className="h-4 w-4 mr-2" />
            Refresh
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <Card key={i} className="p-4">
              <div className="aspect-video bg-muted rounded-lg animate-pulse mb-3"></div>
              <div className="space-y-2">
                <div className="h-4 bg-muted rounded animate-pulse"></div>
                <div className="h-3 bg-muted rounded animate-pulse w-2/3"></div>
              </div>
            </Card>
          ))}
        </div>
      ) : screenshots.length === 0 ? (
        <Card className="p-8 text-center">
          <Camera className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
          <p className="text-muted-foreground">
            No screenshots found for this employee
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {screenshots.map((screenshot) => (
            <Card
              key={screenshot.id}
              className="p-4 hover:shadow-lg transition-shadow cursor-pointer"
              onClick={() => openScreenshotDialog(screenshot)}
            >
              {/* Screenshot Thumbnail */}
              <div className="aspect-video bg-slate-100 rounded-lg mb-3 relative overflow-hidden">
                {screenshot.filePath ? (
                  <img
                    src={`http://localhost:5001/api/visual/screenshot/${screenshot.id}?token=${encodeURIComponent(
                      adminToken
                    )}`}
                    alt="Employee Screenshot"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src =
                        'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="%23f1f5f9"/><text x="50%" y="50%" text-anchor="middle" dy=".3em" fill="%23cbd5e1">No Image</text></svg>';
                    }}
                  />
                ) : (
                  <div className="flex items-center justify-center h-full bg-slate-100">
                    <Camera className="h-8 w-8 text-slate-400" />
                  </div>
                )}

                {/* Risk Score Overlay */}
                <div className="absolute top-2 right-2">
                  <Badge
                    className={`${getRiskColor(
                      screenshot.riskScore
                    )} text-white text-xs`}
                  >
                    {getRiskLabel(screenshot.riskScore)}
                  </Badge>
                </div>
              </div>

              {/* Screenshot Info */}
              <div className="space-y-2">
                <div className="flex items-center gap-1 text-sm text-muted-foreground">
                  <Calendar className="h-3 w-3" />
                  <span>{new Date(screenshot.timestamp).toLocaleString()}</span>
                </div>

                {screenshot.activeWindow && (
                  <div className="text-sm font-medium truncate">
                    {screenshot.activeWindow}
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <div className="text-xs text-muted-foreground">
                    Risk: {(screenshot.riskScore * 100).toFixed(0)}%
                  </div>

                  {(screenshot.ocrKeywords?.length || 0) > 0 && (
                    <AlertTriangle className="h-4 w-4 text-orange-500" />
                  )}
                </div>
                {(screenshot.ocrKeywords?.length || 0) > 0 && (
                  <div className="text-[11px] text-muted-foreground truncate">
                    OCR:{" "}
                    {screenshot.ocrKeywords
                      ?.map((k) => `${k.word}(${k.count})`)
                      .join(", ")}
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Screenshot Detail Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Screenshot Details</DialogTitle>
          </DialogHeader>

          {selectedScreenshot && (
            <div className="space-y-4">
              {/* Large Screenshot */}
              <div className="aspect-video bg-slate-100 rounded-lg overflow-hidden">
                {selectedScreenshot.filePath ? (
                  <img
                    src={`http://localhost:5001/api/visual/screenshot/${selectedScreenshot.id}?token=${encodeURIComponent(
                      adminToken
                    )}`}
                    alt="Employee Screenshot"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="flex items-center justify-center h-full bg-slate-100">
                    <Camera className="h-16 w-16 text-slate-400" />
                  </div>
                )}
              </div>

              {/* Screenshot Metadata */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <h4 className="font-semibold mb-2">Basic Information</h4>
                  <div className="space-y-2 text-sm">
                    <div>
                      <span className="font-medium">Timestamp:</span>{" "}
                      {new Date(selectedScreenshot.timestamp).toLocaleString()}
                    </div>
                    <div>
                      <span className="font-medium">Session ID:</span>{" "}
                      {selectedScreenshot.sessionId || "N/A"}
                    </div>
                    <div>
                      <span className="font-medium">Active Window:</span>{" "}
                      {selectedScreenshot.activeWindow || "Unknown"}
                    </div>
                    <div>
                      <span className="font-medium">Risk Score:</span>
                      <Badge
                        className={`ml-2 ${getRiskColor(
                          selectedScreenshot.riskScore
                        )} text-white`}
                      >
                        {getRiskLabel(selectedScreenshot.riskScore)} (
                        {(selectedScreenshot.riskScore * 100).toFixed(1)}%)
                      </Badge>
                    </div>
                  </div>
                </div>

                {!!selectedScreenshot.ocrKeywords?.length && (
                  <div>
                    <h4 className="font-semibold mb-2">OCR Keyword Analysis</h4>
                    <div className="space-y-2 text-sm">
                      <div>
                        <span className="font-medium">Keyword Hits:</span>{" "}
                        {selectedScreenshot.ocrKeywords
                          ?.map((k) => `${k.word}(${k.count})`)
                          .join(", ")}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex gap-2 pt-4">
                <Button variant="outline" size="sm">
                  <Download className="h-4 w-4 mr-2" />
                  Download
                </Button>
                <Button variant="outline" size="sm">
                  <Eye className="h-4 w-4 mr-2" />
                  View Full Size
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default ScreenMonitor;
