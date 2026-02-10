import { useEffect, useState } from "react";
import { adminApi } from "@/services/adminApi";
import { GlassCard } from "@shared/ui/components/GlassCard";

export default function SettingsPage() {
  const [config, setConfig] = useState<Record<string, any> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    adminApi
      .config()
      .then((res) => setConfig(res.resolvedConfig || {}))
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load config"));
  }, []);

  const updateRetention = async (days: number) => {
    if (!config) return;
    setSaving(true);
    setError("");
    try {
      const next = {
        ...config,
        privacy: {
          ...(config.privacy || {}),
          retention_days_events: days,
        },
      };
      await adminApi.updateConfig(next);
      setConfig(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update config");
    } finally {
      setSaving(false);
    }
  };

  return (
    <GlassCard>
      <h3 style={{ marginTop: 0 }}>Admin Settings</h3>
      {error ? <div className="glass" style={{ marginBottom: 10, borderColor: "rgba(239,68,68,0.4)", color: "#fecaca", padding: 10 }}>{error}</div> : null}
      <p style={{ color: "var(--muted)" }}>
        Event retention days: <strong>{config?.privacy?.retention_days_events ?? "-"}</strong>
      </p>
      <div style={{ display: "flex", gap: 8 }}>
        <button className="btn-primary" disabled={saving} onClick={() => updateRetention(30)}>Set 30</button>
        <button className="btn-primary" disabled={saving} onClick={() => updateRetention(60)}>Set 60</button>
        <button className="btn-primary" disabled={saving} onClick={() => updateRetention(90)}>Set 90</button>
      </div>
    </GlassCard>
  );
}
