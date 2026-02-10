import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { adminApi } from "@/services/adminApi";

type AuthStatus = "loading" | "authenticated" | "unauthenticated";

export interface AdminUser {
  username: string;
  email: string;
  role: string;
  permissions: string[];
}

interface AuthContextValue {
  status: AuthStatus;
  user: AdminUser | null;
  login: (token: string, user: AdminUser) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AdminAuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AdminUser | null>(null);

  useEffect(() => {
    const token = localStorage.getItem("adminToken");
    const cached = localStorage.getItem("adminUser");

    if (!token) {
      setStatus("unauthenticated");
      return;
    }

    if (cached) {
      try {
        setUser(JSON.parse(cached));
      } catch {
        localStorage.removeItem("adminUser");
      }
    }

    let cancelled = false;
    adminApi
      .verify()
      .then((resp) => {
        if (cancelled) return;
        if (resp?.success) {
          setUser(resp.admin);
          localStorage.setItem("adminUser", JSON.stringify(resp.admin));
          setStatus("authenticated");
          return;
        }
        localStorage.removeItem("adminToken");
        localStorage.removeItem("adminUser");
        setStatus("unauthenticated");
      })
      .catch(() => {
        if (cancelled) return;
        localStorage.removeItem("adminToken");
        localStorage.removeItem("adminUser");
        setStatus("unauthenticated");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      login: (token: string, nextUser: AdminUser) => {
        localStorage.setItem("adminToken", token);
        localStorage.setItem("adminUser", JSON.stringify(nextUser));
        setUser(nextUser);
        setStatus("authenticated");
      },
      logout: () => {
        localStorage.removeItem("adminToken");
        localStorage.removeItem("adminUser");
        setUser(null);
        setStatus("unauthenticated");
      },
    }),
    [status, user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAdminAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAdminAuth must be used within AdminAuthProvider");
  return context;
};
