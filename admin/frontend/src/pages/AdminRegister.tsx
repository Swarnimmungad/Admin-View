import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { adminApi } from "@/services/adminApi";

export default function AdminRegister() {
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [role, setRole] = useState("security-analyst");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }
    setLoading(true);
    setError("");

    try {
      await adminApi.register({ username, email: email.trim().toLowerCase(), password, role });
      navigate("/admin/login", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app-noise" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20 }}>
      <form className="glass-strong" style={{ width: "100%", maxWidth: 460, padding: 24 }} onSubmit={submit}>
        <h1 style={{ margin: 0, fontSize: 28 }}>Register Admin</h1>
        <p style={{ marginTop: 8, color: "var(--muted)" }}>Create a new admin account.</p>
        {error ? <div className="glass" style={{ marginTop: 12, borderColor: "rgba(239,68,68,0.4)", color: "#fecaca", padding: 10 }}>{error}</div> : null}

        <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
          <input className="input-glass" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" required />
          <input className="input-glass" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" required />
          <select className="input-glass" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="security-analyst">Security Analyst</option>
            <option value="manager">Manager</option>
            <option value="super-admin">Super Admin</option>
          </select>
          <input className="input-glass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={6} placeholder="Password" required />
          <input className="input-glass" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} minLength={6} placeholder="Confirm Password" required />
        </div>

        <button className="btn-primary" style={{ marginTop: 14, width: "100%" }} disabled={loading} type="submit">
          {loading ? "Creating..." : "Register"}
        </button>
        <div style={{ marginTop: 12, color: "var(--muted)", fontSize: 14 }}>
          Already have account? <Link to="/admin/login" style={{ color: "var(--accent-3)" }}>Login</Link>
        </div>
      </form>
    </div>
  );
}
