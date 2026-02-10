import { FormEvent, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Shield } from "lucide-react";
import { apiClient } from "@/services/apiClient";
import { useAdminAuth } from "@/routes/adminAuth";
import { useGsapReveal } from "@/animations/gsap";

export default function AdminLogin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAdminAuth();
  const revealRef = useGsapReveal([]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setError("");

    try {
      const result = await apiClient.login(email.trim().toLowerCase(), password);
      if (!result.success || !result.token || !result.admin) {
        throw new Error(result.message || "Login failed");
      }

      login(result.token, result.admin);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from || "/app/dashboard", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="su-app-shell flex min-h-screen items-center justify-center px-4 py-10">
      <form
        ref={revealRef}
        onSubmit={onSubmit}
        className="su-card w-full max-w-md rounded-2xl p-7 shadow-2xl"
      >
        <div className="mb-6 flex items-center gap-3">
          <div className="rounded-xl bg-blue-600/20 p-2 text-blue-300">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-white">Admin Login</h1>
            <p className="text-sm text-slate-400">Access AdminView security console</p>
          </div>
        </div>

        {error ? (
          <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</div>
        ) : null}

        <label className="mb-3 block text-sm text-slate-300">
          Email
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            type="email"
            required
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900/50 px-3 py-2 text-sm text-slate-100"
            placeholder="admin@adminview.ai"
          />
        </label>

        <label className="mb-5 block text-sm text-slate-300">
          Password
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type="password"
            required
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900/50 px-3 py-2 text-sm text-slate-100"
          />
        </label>

        <button
          disabled={loading}
          className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {loading ? "Signing in..." : "Sign in"}
        </button>
        <div className="mt-4 text-center text-sm text-slate-400">
          Need admin account? <Link className="text-blue-300" to="/register">Register</Link>
        </div>
      </form>
    </div>
  );
}
