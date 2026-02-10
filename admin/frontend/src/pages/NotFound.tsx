import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <div className="app-noise" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
      <div className="glass" style={{ padding: 20, textAlign: "center" }}>
        <h1 style={{ marginTop: 0 }}>404</h1>
        <p style={{ color: "var(--muted)" }}>Page not found</p>
        <Link className="btn-primary" style={{ textDecoration: "none" }} to="/admin">Home</Link>
      </div>
    </div>
  );
}
