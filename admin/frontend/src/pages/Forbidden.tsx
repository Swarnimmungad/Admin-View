import { Link } from "react-router-dom";

export default function Forbidden() {
  return (
    <div className="app-noise" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
      <div className="glass" style={{ padding: 20, textAlign: "center" }}>
        <h1 style={{ marginTop: 0 }}>Forbidden</h1>
        <p style={{ color: "var(--muted)" }}>You do not have permission to view this page.</p>
        <Link className="btn-primary" style={{ textDecoration: "none" }} to="/admin/app/dashboard">Dashboard</Link>
      </div>
    </div>
  );
}
