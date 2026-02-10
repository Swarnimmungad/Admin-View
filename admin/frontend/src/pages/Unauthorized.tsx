import { Link } from "react-router-dom";

export default function Unauthorized() {
  return (
    <div className="app-noise" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
      <div className="glass" style={{ padding: 20, textAlign: "center" }}>
        <h1 style={{ marginTop: 0 }}>Unauthorized</h1>
        <p style={{ color: "var(--muted)" }}>Authentication is required.</p>
        <Link className="btn-primary" style={{ textDecoration: "none" }} to="/admin/login">Go to login</Link>
      </div>
    </div>
  );
}
