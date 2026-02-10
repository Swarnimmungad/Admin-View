import type { ReactNode } from "react";
import { Card } from "./Card";

export const StatCard = ({ title, value, icon }: { title: string; value: string | number; icon?: ReactNode }) => (
  <Card className="p-4">
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      <div style={{ fontSize: 12, color: "var(--su-text-muted)", textTransform: "uppercase", letterSpacing: ".05em" }}>{title}</div>
      <div>{icon}</div>
    </div>
    <div style={{ marginTop: 8, fontSize: 28, fontWeight: 700 }}>{value}</div>
  </Card>
);
