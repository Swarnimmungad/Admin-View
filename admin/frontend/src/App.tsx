import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
const Settings = lazy(() => import("@/pages/Settings"));
const Audit = lazy(() => import("@/pages/Audit"));
const Unauthorized = lazy(() => import("@/pages/Unauthorized"));
const Forbidden = lazy(() => import("@/pages/Forbidden"));
const NotFound = lazy(() => import("@/pages/NotFound"));

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1, staleTime: 20_000 } },
});

export default function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AdminAuthProvider>
          <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <Suspense fallback={<RouteLoader label="Loading" />}>
              <Routes>
                <Route path="/" element={<Navigate to="/admin" replace />} />
                <Route path="/admin" element={<Index />} />

                <Route element={<PublicOnlyRoute />}>
                  <Route path="/admin/login" element={<AdminLogin />} />
                  <Route path="/admin/register" element={<AdminRegister />} />
                </Route>

                <Route element={<RequireAdminAuth />}>
                  <Route path="/admin/app" element={<AppShell />}>
                    <Route index element={<Navigate to="dashboard" replace />} />
                    <Route path="dashboard" element={<Dashboard />} />
                    <Route path="departments" element={<Departments />} />
                    <Route path="departments/:id" element={<DepartmentDetail />} />
                    <Route path="cases" element={<Cases />} />
                    <Route path="cases/:id" element={<CaseDetail />} />
                    <Route path="audit" element={<Audit />} />
                    <Route path="settings" element={<Settings />} />
                  </Route>
                </Route>

                <Route path="/unauthorized" element={<Unauthorized />} />
                <Route path="/forbidden" element={<Forbidden />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </AdminAuthProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
