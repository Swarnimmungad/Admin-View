import { useState, useEffect } from "react";
import {
  User,
  Mail,
  Shield,
  Settings,
  Clock,
  Key,
  Bell,
  Globe,
  Edit3,
  Save,
  X,
  Calendar,
  Database,
  Activity,
  Users,
  BarChart3,
  AlertTriangle,
  Smartphone,
  Monitor,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { threatGuardAPI } from "@/services/api";
import { useToast } from "@/hooks/use-toast";

interface AdminUser {
  _id: string;
  username: string;
  email: string;
  role: string;
  permissions: string[];
  lastLogin: string;
  isActive: boolean;
  profile: {
    firstName: string;
    lastName: string;
    phone: string;
    department: string;
    position: string;
    avatar: string;
  };
  preferences: {
    theme: string;
    language: string;
    notifications: {
      email: boolean;
      browser: boolean;
      mobile: boolean;
    };
    dashboard: {
      defaultView: string;
      refreshInterval: number;
      showAlerts: boolean;
    };
  };
  security: {
    twoFactorEnabled: boolean;
    lastPasswordChange: string;
    sessionTimeout: number;
    allowedIPs: string[];
  };
  systemStats: {
    totalLogins: number;
    averageSessionDuration: number;
    lastIpAddress: string;
    browserInfo: string;
  };
}

interface SystemStats {
  totalEmployees: number;
  activeEmployees: number;
  totalAlerts: number;
  criticalAlerts: number;
  systemUptime: string;
  lastSyncTime: string;
  databaseSize: string;
  totalSessions: number;
}

export function AdminProfile() {
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);
  const [systemStats, setSystemStats] = useState<SystemStats | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("profile");
  const { toast } = useToast();

  useEffect(() => {
    fetchAdminProfile();
    fetchSystemStats();
  }, []);

  const fetchAdminProfile = async () => {
    try {
      const response = await threatGuardAPI.getAdminProfile();
      if (response.success && response.admin) {
        setAdminUser(response.admin);
      }
    } catch (error) {
      console.error("Failed to fetch admin profile:", error);
      toast({
        title: "Error",
        description: "Failed to load admin profile",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const fetchSystemStats = async () => {
    try {
      const response = await threatGuardAPI.getSystemStats();
      if (response.success && response.stats) {
        setSystemStats(response.stats);
      }
    } catch (error) {
      console.error("Failed to fetch system stats:", error);
    }
  };

  const handleSaveProfile = async () => {
    if (!adminUser) return;

    try {
      const response = await threatGuardAPI.updateAdminProfile(adminUser);
      if (response.success) {
        setIsEditing(false);
        toast({
          title: "Success",
          description: "Profile updated successfully",
        });
      } else {
        toast({
          title: "Error",
          description: "Failed to update profile",
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Failed to update admin profile:", error);
      toast({
        title: "Error",
        description: "Failed to update profile",
        variant: "destructive",
      });
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleString();
  };

  if (loading || !adminUser) {
    return (
      <div className="min-h-screen bg-gray-900 flex items-center justify-center">
        <div className="text-white">Loading admin profile...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-900 text-white p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold">Admin Profile</h1>
          <p className="text-gray-400">
            Manage your profile and system preferences
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Badge className="bg-sky-600 text-white">
            <Shield className="h-3 w-3 mr-1" />
            {adminUser.role.toUpperCase()}
          </Badge>
          {isEditing ? (
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={handleSaveProfile}
                className="bg-sky-600 hover:bg-sky-700"
              >
                <Save className="h-4 w-4 mr-2" />
                Save
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setIsEditing(false)}
              >
                <X className="h-4 w-4 mr-2" />
                Cancel
              </Button>
            </div>
          ) : (
            <Button
              size="sm"
              onClick={() => setIsEditing(true)}
              className="bg-blue-600 hover:bg-blue-700"
            >
              <Edit3 className="h-4 w-4 mr-2" />
              Edit Profile
            </Button>
          )}
        </div>
      </div>

      {/* Profile Summary Card */}
      <Card className="p-6 mb-6 bg-gray-800 border-gray-700">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-6">
            <div className="w-24 h-24 rounded-full bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center">
              <span className="text-2xl font-bold text-white">
                {(
                  adminUser.profile?.firstName?.[0] || adminUser.username[0]
                ).toUpperCase()}
                {(adminUser.profile?.lastName?.[0] || "").toUpperCase()}
              </span>
            </div>
            <div>
              <h2 className="text-2xl font-bold text-white">
                {adminUser.profile?.firstName && adminUser.profile?.lastName
                  ? `${adminUser.profile.firstName} ${adminUser.profile.lastName}`
                  : adminUser.username}
              </h2>
              <p className="text-gray-400">{adminUser.email}</p>
              <p className="text-gray-400">
                {adminUser.profile?.position || "System Administrator"} •{" "}
                {adminUser.profile?.department || "IT Security"}
              </p>
              <div className="flex items-center gap-3 mt-2">
                <Badge
                  className={adminUser.isActive ? "bg-sky-600" : "bg-red-600"}
                >
                  {adminUser.isActive ? "ACTIVE" : "INACTIVE"}
                </Badge>
                <Badge
                  variant="outline"
                  className="border-gray-600 text-gray-300"
                >
                  {adminUser.permissions.length} Permissions
                </Badge>
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-sm text-gray-400">Last Login</div>
            <div className="text-white font-medium">
              {formatDate(adminUser.lastLogin)}
            </div>
            <div className="text-sm text-gray-400 mt-2">Total Logins</div>
            <div className="text-white font-medium">
              {adminUser.systemStats?.totalLogins || 0}
            </div>
          </div>
        </div>
      </Card>

      {/* System Overview Cards */}
      {systemStats && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-6">
          <Card className="p-4 bg-gray-800 border-gray-700">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-400">Total Employees</p>
                <p className="text-2xl font-bold text-white">
                  {systemStats.totalEmployees}
                </p>
              </div>
              <Users className="h-8 w-8 text-blue-400" />
            </div>
          </Card>
          <Card className="p-4 bg-gray-800 border-gray-700">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-400">Active Sessions</p>
                <p className="text-2xl font-bold text-white">
                  {systemStats.activeEmployees}
                </p>
              </div>
              <Monitor className="h-8 w-8 text-sky-400" />
            </div>
          </Card>
          <Card className="p-4 bg-gray-800 border-gray-700">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-400">Critical Alerts</p>
                <p className="text-2xl font-bold text-red-400">
                  {systemStats.criticalAlerts}
                </p>
              </div>
              <AlertTriangle className="h-8 w-8 text-red-400" />
            </div>
          </Card>
          <Card className="p-4 bg-gray-800 border-gray-700">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-400">System Uptime</p>
                <p className="text-2xl font-bold text-white">
                  {systemStats.systemUptime}
                </p>
              </div>
              <Activity className="h-8 w-8 text-sky-400" />
            </div>
          </Card>
        </div>
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="bg-gray-800 border-gray-700">
          <TabsTrigger
            value="profile"
            className="text-gray-300 data-[state=active]:text-white"
          >
            Profile
          </TabsTrigger>
          <TabsTrigger
            value="security"
            className="text-gray-300 data-[state=active]:text-white"
          >
            Security
          </TabsTrigger>
          <TabsTrigger
            value="preferences"
            className="text-gray-300 data-[state=active]:text-white"
          >
            Preferences
          </TabsTrigger>
          <TabsTrigger
            value="permissions"
            className="text-gray-300 data-[state=active]:text-white"
          >
            Permissions
          </TabsTrigger>
        </TabsList>

        {/* Profile Tab */}
        <TabsContent value="profile" className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card className="p-6 bg-gray-800 border-gray-700">
              <h3 className="text-lg font-semibold text-white mb-4">
                Personal Information
              </h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    First Name
                  </label>
                  {isEditing ? (
                    <Input
                      value={adminUser.profile?.firstName || ""}
                      onChange={(e) =>
                        setAdminUser((prev) =>
                          prev
                            ? {
                                ...prev,
                                profile: {
                                  ...prev.profile,
                                  firstName: e.target.value,
                                },
                              }
                            : null
                        )
                      }
                      className="bg-gray-700 border-gray-600 text-white"
                    />
                  ) : (
                    <p className="text-white">
                      {adminUser.profile?.firstName || "Not set"}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Last Name
                  </label>
                  {isEditing ? (
                    <Input
                      value={adminUser.profile?.lastName || ""}
                      onChange={(e) =>
                        setAdminUser((prev) =>
                          prev
                            ? {
                                ...prev,
                                profile: {
                                  ...prev.profile,
                                  lastName: e.target.value,
                                },
                              }
                            : null
                        )
                      }
                      className="bg-gray-700 border-gray-600 text-white"
                    />
                  ) : (
                    <p className="text-white">
                      {adminUser.profile?.lastName || "Not set"}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Email
                  </label>
                  <p className="text-white">{adminUser.email}</p>
                  <p className="text-xs text-gray-500">
                    Email cannot be changed
                  </p>
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Phone
                  </label>
                  {isEditing ? (
                    <Input
                      value={adminUser.profile?.phone || ""}
                      onChange={(e) =>
                        setAdminUser((prev) =>
                          prev
                            ? {
                                ...prev,
                                profile: {
                                  ...prev.profile,
                                  phone: e.target.value,
                                },
                              }
                            : null
                        )
                      }
                      className="bg-gray-700 border-gray-600 text-white"
                    />
                  ) : (
                    <p className="text-white">
                      {adminUser.profile?.phone || "Not set"}
                    </p>
                  )}
                </div>
              </div>
            </Card>

            <Card className="p-6 bg-gray-800 border-gray-700">
              <h3 className="text-lg font-semibold text-white mb-4">
                Work Information
              </h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Position
                  </label>
                  {isEditing ? (
                    <Input
                      value={adminUser.profile?.position || ""}
                      onChange={(e) =>
                        setAdminUser((prev) =>
                          prev
                            ? {
                                ...prev,
                                profile: {
                                  ...prev.profile,
                                  position: e.target.value,
                                },
                              }
                            : null
                        )
                      }
                      className="bg-gray-700 border-gray-600 text-white"
                    />
                  ) : (
                    <p className="text-white">
                      {adminUser.profile?.position || "System Administrator"}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Department
                  </label>
                  {isEditing ? (
                    <Select
                      value={adminUser.profile?.department || ""}
                      onValueChange={(value) =>
                        setAdminUser((prev) =>
                          prev
                            ? {
                                ...prev,
                                profile: { ...prev.profile, department: value },
                              }
                            : null
                        )
                      }
                    >
                      <SelectTrigger className="bg-gray-700 border-gray-600 text-white">
                        <SelectValue placeholder="Select department" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="IT Security">IT Security</SelectItem>
                        <SelectItem value="Administration">
                          Administration
                        </SelectItem>
                        <SelectItem value="Operations">Operations</SelectItem>
                        <SelectItem value="Management">Management</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : (
                    <p className="text-white">
                      {adminUser.profile?.department || "IT Security"}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Username
                  </label>
                  <p className="text-white">{adminUser.username}</p>
                  <p className="text-xs text-gray-500">
                    Username cannot be changed
                  </p>
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Role
                  </label>
                  <p className="text-white">{adminUser.role}</p>
                  <p className="text-xs text-gray-500">
                    Role managed by system
                  </p>
                </div>
              </div>
            </Card>
          </div>
        </TabsContent>

        {/* Security Tab */}
        <TabsContent value="security" className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card className="p-6 bg-gray-800 border-gray-700">
              <h3 className="text-lg font-semibold text-white mb-4">
                Security Settings
              </h3>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="block text-sm text-white">
                      Two-Factor Authentication
                    </label>
                    <p className="text-xs text-gray-400">
                      Add an extra layer of security
                    </p>
                  </div>
                  <Switch
                    checked={adminUser.security?.twoFactorEnabled || false}
                    onCheckedChange={(checked) =>
                      setAdminUser((prev) =>
                        prev
                          ? {
                              ...prev,
                              security: {
                                ...prev.security,
                                twoFactorEnabled: checked,
                              },
                            }
                          : null
                      )
                    }
                  />
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Last Password Change
                  </label>
                  <p className="text-white">
                    {formatDate(
                      adminUser.security?.lastPasswordChange ||
                        adminUser.lastLogin
                    )}
                  </p>
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Session Timeout (minutes)
                  </label>
                  {isEditing ? (
                    <Input
                      type="number"
                      value={adminUser.security?.sessionTimeout || 60}
                      onChange={(e) =>
                        setAdminUser((prev) =>
                          prev
                            ? {
                                ...prev,
                                security: {
                                  ...prev.security,
                                  sessionTimeout: parseInt(e.target.value),
                                },
                              }
                            : null
                        )
                      }
                      className="bg-gray-700 border-gray-600 text-white"
                    />
                  ) : (
                    <p className="text-white">
                      {adminUser.security?.sessionTimeout || 60} minutes
                    </p>
                  )}
                </div>
                <div>
                  <Button className="w-full bg-blue-600 hover:bg-blue-700">
                    <Key className="h-4 w-4 mr-2" />
                    Change Password
                  </Button>
                </div>
              </div>
            </Card>

            <Card className="p-6 bg-gray-800 border-gray-700">
              <h3 className="text-lg font-semibold text-white mb-4">
                Login Information
              </h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Last IP Address
                  </label>
                  <p className="text-white font-mono">
                    {adminUser.systemStats?.lastIpAddress || "192.168.1.1"}
                  </p>
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Browser Info
                  </label>
                  <p className="text-white text-sm">
                    {adminUser.systemStats?.browserInfo || "Chrome 120.0.0"}
                  </p>
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Avg Session Duration
                  </label>
                  <p className="text-white">
                    {Math.round(
                      adminUser.systemStats?.averageSessionDuration || 120
                    )}{" "}
                    minutes
                  </p>
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Allowed IP Addresses
                  </label>
                  <div className="space-y-1">
                    {(adminUser.security?.allowedIPs || ["Any IP"]).map(
                      (ip, index) => (
                        <p key={index} className="text-white font-mono text-sm">
                          {ip}
                        </p>
                      )
                    )}
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </TabsContent>

        {/* Preferences Tab */}
        <TabsContent value="preferences" className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card className="p-6 bg-gray-800 border-gray-700">
              <h3 className="text-lg font-semibold text-white mb-4">
                Dashboard Preferences
              </h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Default View
                  </label>
                  <Select
                    value={
                      adminUser.preferences?.dashboard?.defaultView ||
                      "overview"
                    }
                    onValueChange={(value) =>
                      setAdminUser((prev) =>
                        prev
                          ? {
                              ...prev,
                              preferences: {
                                ...prev.preferences,
                                dashboard: {
                                  ...prev.preferences?.dashboard,
                                  defaultView: value,
                                },
                              },
                            }
                          : null
                      )
                    }
                  >
                    <SelectTrigger className="bg-gray-700 border-gray-600 text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="overview">Overview</SelectItem>
                      <SelectItem value="employees">Employees</SelectItem>
                      <SelectItem value="alerts">Alerts</SelectItem>
                      <SelectItem value="analytics">Analytics</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="block text-sm text-gray-400 mb-1">
                    Refresh Interval (seconds)
                  </label>
                  <Input
                    type="number"
                    value={
                      adminUser.preferences?.dashboard?.refreshInterval || 30
                    }
                    onChange={(e) =>
                      setAdminUser((prev) =>
                        prev
                          ? {
                              ...prev,
                              preferences: {
                                ...prev.preferences,
                                dashboard: {
                                  ...prev.preferences?.dashboard,
                                  refreshInterval: parseInt(e.target.value),
                                },
                              },
                            }
                          : null
                      )
                    }
                    className="bg-gray-700 border-gray-600 text-white"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <label className="block text-sm text-white">
                      Show Real-time Alerts
                    </label>
                    <p className="text-xs text-gray-400">
                      Display alert notifications
                    </p>
                  </div>
                  <Switch
                    checked={
                      adminUser.preferences?.dashboard?.showAlerts !== false
                    }
                    onCheckedChange={(checked) =>
                      setAdminUser((prev) =>
                        prev
                          ? {
                              ...prev,
                              preferences: {
                                ...prev.preferences,
                                dashboard: {
                                  ...prev.preferences?.dashboard,
                                  showAlerts: checked,
                                },
                              },
                            }
                          : null
                      )
                    }
                  />
                </div>
              </div>
            </Card>

            <Card className="p-6 bg-gray-800 border-gray-700">
              <h3 className="text-lg font-semibold text-white mb-4">
                Notification Settings
              </h3>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="block text-sm text-white">
                      Email Notifications
                    </label>
                    <p className="text-xs text-gray-400">
                      Receive alerts via email
                    </p>
                  </div>
                  <Switch
                    checked={
                      adminUser.preferences?.notifications?.email !== false
                    }
                    onCheckedChange={(checked) =>
                      setAdminUser((prev) =>
                        prev
                          ? {
                              ...prev,
                              preferences: {
                                ...prev.preferences,
                                notifications: {
                                  ...prev.preferences?.notifications,
                                  email: checked,
                                },
                              },
                            }
                          : null
                      )
                    }
                  />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <label className="block text-sm text-white">
                      Browser Notifications
                    </label>
                    <p className="text-xs text-gray-400">
                      Show browser push notifications
                    </p>
                  </div>
                  <Switch
                    checked={
                      adminUser.preferences?.notifications?.browser !== false
                    }
                    onCheckedChange={(checked) =>
                      setAdminUser((prev) =>
                        prev
                          ? {
                              ...prev,
                              preferences: {
                                ...prev.preferences,
                                notifications: {
                                  ...prev.preferences?.notifications,
                                  browser: checked,
                                },
                              },
                            }
                          : null
                      )
                    }
                  />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <label className="block text-sm text-white">
                      Mobile Notifications
                    </label>
                    <p className="text-xs text-gray-400">
                      Send to mobile devices
                    </p>
                  </div>
                  <Switch
                    checked={
                      adminUser.preferences?.notifications?.mobile !== false
                    }
                    onCheckedChange={(checked) =>
                      setAdminUser((prev) =>
                        prev
                          ? {
                              ...prev,
                              preferences: {
                                ...prev.preferences,
                                notifications: {
                                  ...prev.preferences?.notifications,
                                  mobile: checked,
                                },
                              },
                            }
                          : null
                      )
                    }
                  />
                </div>
              </div>
            </Card>
          </div>
        </TabsContent>

        {/* Permissions Tab */}
        <TabsContent value="permissions" className="space-y-6">
          <Card className="p-6 bg-gray-800 border-gray-700">
            <h3 className="text-lg font-semibold text-white mb-4">
              Admin Permissions
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {adminUser.permissions.map((permission, index) => (
                <div
                  key={index}
                  className="flex items-center gap-3 p-3 bg-gray-700 rounded-lg"
                >
                  <Shield className="h-5 w-5 text-sky-400" />
                  <span className="text-white font-medium">{permission}</span>
                </div>
              ))}
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
