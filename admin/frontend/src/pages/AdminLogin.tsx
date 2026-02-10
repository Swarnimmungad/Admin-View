import { FormEvent, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { adminApi } from "@/services/adminApi";
import { useAdminAuth } from "@/routes/adminAuth";

export default function AdminLogin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAdminAuth();

  const from = (location.state as { from?: string } | null)?.from || "/admin/app/dashboard";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      const res = await adminApi.login(email.trim().toLowerCase(), password);
      login(res.token, res.admin);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app-noise" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20 }}>
      <form className="glass-strong" style={{ width: "100%", maxWidth: 420, padding: 24 }} onSubmit={submit}>
        <h1 style={{ margin: 0, fontSize: 28 }}>Admin Login</h1>
        <p style={{ marginTop: 8, color: "var(--muted)" }}>Sign in to AdminView operations console.</p>
        {error ? <div className="glass" style={{ marginTop: 12, borderColor: "rgba(239,68,68,0.4)", color: "#fecaca", padding: 10 }}>{error}</div> : null}

        <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
          <input className="input-glass" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" required />
          <input className="input-glass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" required />
        </div>

        <button className="btn-primary" style={{ marginTop: 14, width: "100%" }} disabled={loading} type="submit">
          {loading ? "Signing in..." : "Login"}
        </button>
        <div style={{ marginTop: 12, color: "var(--muted)", fontSize: 14 }}>
          Need account? <Link to="/admin/register" style={{ color: "var(--accent-3)" }}>Register</Link>
        </div>
      </form>
    </div>
  );
}
