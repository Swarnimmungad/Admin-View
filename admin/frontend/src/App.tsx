import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AdminAuthProvider } from "@/routes/adminAuth";
import { PublicOnlyRoute, RequireAdminAuth } from "@/routes/guards";
import { AppShell } from "@/components/app/AppShell";
import { RouteLoader } from "@/components/app/RouteLoader";
import { ErrorBoundary } from "@/components/app/ErrorBoundary";

const Index = lazy(() => import("@/pages/Index"));
const AdminLogin = lazy(() => import("@/pages/AdminLogin"));
const AdminRegister = lazy(() => import("@/pages/AdminRegister"));
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const Departments = lazy(() => import("@/pages/Departments"));
const DepartmentDetail = lazy(() => import("@/pages/DepartmentDetail"));
const Cases = lazy(() => import("@/pages/Cases"));
const CaseDetail = lazy(() => import("@/pages/CaseDetail"));
const Monitoring = lazy(() => import("@/pages/Monitoring"));
const Settings = lazy(() => import("@/pages/Settings"));
const Audit = lazy(() => import("@/pages/Audit"));
const Unauthorized = lazy(() => import("@/pages/Unauthorized"));
const Forbidden = lazy(() => import("@/pages/Forbidden"));
const NotFound = lazy(() => import("@/pages/NotFound"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 30_000,
    },
  },
});

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <AdminAuthProvider>
            <BrowserRouter
              future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
            >
              <Suspense fallback={<RouteLoader label="Loading" />}>
                <Routes>
                  <Route path="/" element={<Index />} />
                  <Route element={<PublicOnlyRoute />}>
                    <Route path="/login" element={<AdminLogin />} />
                    <Route path="/register" element={<AdminRegister />} />
                  </Route>

                  <Route element={<RequireAdminAuth />}>
                    <Route path="/dashboard" element={<Navigate to="/app/dashboard" replace />} />
                    <Route path="/cases" element={<Navigate to="/app/cases" replace />} />
                    <Route path="/monitoring" element={<Navigate to="/app/monitoring" replace />} />
                    <Route path="/config" element={<Navigate to="/app/settings" replace />} />
                    <Route path="/app" element={<AppShell />}>
                      <Route index element={<Navigate to="dashboard" replace />} />
                      <Route path="dashboard" element={<Dashboard />} />
                      <Route path="departments" element={<Departments />} />
                      <Route path="departments/:id" element={<DepartmentDetail />} />
                      <Route path="cases" element={<Cases />} />
                      <Route path="cases/:id" element={<CaseDetail />} />
                      <Route path="monitoring" element={<Monitoring />} />
                      <Route path="settings" element={<Settings />} />
                      <Route path="audit" element={<Audit />} />
                    </Route>
                  </Route>

                  <Route path="/unauthorized" element={<Unauthorized />} />
                  <Route path="/forbidden" element={<Forbidden />} />
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
          </AdminAuthProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
