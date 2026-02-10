import { GlassCard } from "./GlassCard";

export function StatCard({
  label,
  value,
  trend,
}: {
  label: string;
  value: string | number;
  trend?: string;
}) {
  return (
    <GlassCard style={{ background: "var(--grad-kpi)" }}>
      <div style={{ fontSize: 12, color: "var(--muted)", textTransform: "uppercase", letterSpacing: 0.4 }}>{label}</div>
      <div style={{ fontSize: 28, fontWeight: 700, marginTop: 8 }}>{value}</div>
      {trend ? <div style={{ fontSize: 12, color: "var(--accent-3)", marginTop: 6 }}>{trend}</div> : null}
    </GlassCard>
  );
}
