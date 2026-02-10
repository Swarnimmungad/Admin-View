import { GlassCard } from "./GlassCard";

export function EmptyState({ title, message }: { title: string; message: string }) {
  return (
    <GlassCard style={{ textAlign: "center", padding: 28 }}>
      <h3 style={{ margin: 0, fontSize: 20 }}>{title}</h3>
      <p style={{ marginTop: 8, color: "var(--muted)" }}>{message}</p>
    </GlassCard>
  );
}
