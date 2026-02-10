import { Link } from "react-router-dom";
import { Eye, ShieldCheck, Workflow } from "lucide-react";
import { GlassCard } from "@shared/ui/components/GlassCard";

export default function AdminLanding() {
  return (
    <div className="app-noise" style={{ minHeight: "100vh", padding: 20 }}>
      <div style={{ maxWidth: 1180, margin: "0 auto", display: "grid", gap: 14 }}>
        <GlassCard style={{ padding: 30 }}>
          <h1 style={{ margin: 0, fontSize: 44 }}>AdminView Enterprise Insider Risk</h1>
          <p style={{ marginTop: 10, color: "var(--muted)", maxWidth: 820 }}>
            Case-driven investigation with explainable scoring, redacted evidence, and strict reason-for-access controls.
          </p>
          <div style={{ display: "flex", gap: 10, marginTop: 12 }}>
            <Link className="btn-primary" style={{ textDecoration: "none" }} to="/admin/login">Admin Login</Link>
            <a className="pill" style={{ textDecoration: "none" }} href="http://localhost:8080/login">Employee App</a>
          </div>
        </GlassCard>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 12 }}>
          <GlassCard>
            <div className="pill"><ShieldCheck size={14} /> Privacy-first</div>
            <h3>Redacted Evidence</h3>
            <p style={{ color: "var(--muted)" }}>Only redacted thumbnails and keyword-level OCR metadata.</p>
          </GlassCard>
          <GlassCard>
            <div className="pill"><Workflow size={14} /> Case Workflow</div>
            <h3>Role-based Actions</h3>
            <p style={{ color: "var(--muted)" }}>Acknowledge, escalate, and close with immutable audit logs.</p>
          </GlassCard>
          <GlassCard>
            <div className="pill"><Eye size={14} /> Explainability</div>
            <h3>Score Drivers</h3>
            <p style={{ color: "var(--muted)" }}>Trend lines and trigger reasons mapped to each case timeline.</p>
          </GlassCard>
        </div>
      </div>
    </div>
  );
}
