import { Link } from "react-router-dom";
import { Shield, Eye, LineChart, Lock } from "lucide-react";
import { useRef } from "react";
import { useEntranceAnimation } from "@shared/animation/useEntranceAnimation";
import { Card } from "@shared/ui/components/Card";
import { Button } from "@shared/ui/components/Button";

const features = [
  { icon: Eye, title: "Privacy-first evidence", body: "Only redacted thumbnails and keyword hits are retained." },
  { icon: LineChart, title: "ITS scoring", body: "Ensemble-driven risk scoring with rule and behavior context." },
  { icon: Lock, title: "Audit and access control", body: "Reason-for-access and immutable audit trail for every action." },
];

export default function Index() {
  const ref = useRef<HTMLDivElement | null>(null);
  useEntranceAnimation(ref);

  return (
    <div className="su-app-shell">
      <div ref={ref} className="su-page" style={{ maxWidth: 1180, paddingTop: 48, paddingBottom: 42 }}>
        <Card className="js-entrance" style={{ padding: 28, marginBottom: 20, borderRadius: 24 }}>
          <div className="su-badge" style={{ marginBottom: 12 }}>
            <Shield size={14} style={{ marginRight: 6 }} /> Enterprise Insider Threat Console
          </div>
          <h1 style={{ fontSize: 44, lineHeight: 1.12, margin: 0, maxWidth: 850 }}>
            AdminView security operations with evidence control and explainable risk.
          </h1>
          <p style={{ marginTop: 12, color: "var(--su-text-muted)", maxWidth: 780 }}>
            Investigate alerts, review redacted artifacts, and close cases with clear, auditable actions.
          </p>
          <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
            <Link to="/login"><Button>Admin Login</Button></Link>
            <a href="http://localhost:8080"><Button variant="secondary">Employee App</Button></a>
          </div>
        </Card>

        <section className="su-grid" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
          {features.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.title} className="js-entrance" style={{ padding: 16 }}>
                <div className="su-badge" style={{ marginBottom: 10 }}>
                  <Icon size={14} style={{ marginRight: 6 }} /> Feature
                </div>
                <h2 style={{ margin: "0 0 6px", fontSize: 18 }}>{item.title}</h2>
                <p style={{ margin: 0, color: "var(--su-text-muted)", fontSize: 14 }}>{item.body}</p>
              </Card>
            );
          })}
        </section>
      </div>
    </div>
  );
}
