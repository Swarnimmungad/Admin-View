import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAdminAuth } from "@/routes/adminAuth";
import { RouteLoader } from "@/components/app/RouteLoader";

export const RequireAdminAuth = () => {
  const { status } = useAdminAuth();
  const location = useLocation();

  if (status === "loading") {
    return <RouteLoader label="Verifying session" />;
  }

  if (status !== "authenticated") {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <Outlet />;
};

export const PublicOnlyRoute = () => {
  const { status } = useAdminAuth();

  if (status === "loading") {
    return <RouteLoader label="Checking session" />;
  }

  if (status === "authenticated") {
    return <Navigate to="/app/dashboard" replace />;
  }

  return <Outlet />;
};
