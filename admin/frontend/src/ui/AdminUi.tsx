import { PropsWithChildren } from "react";
import type { ReactNode } from "react";

export const PageHeader = ({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) => (
  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
    <div>
      <h1 className="text-2xl font-semibold" style={{ color: "var(--su-text)" }}>
        {title}
      </h1>
      {subtitle ? (
        <p className="text-sm" style={{ color: "var(--su-text-muted)" }}>
          {subtitle}
        </p>
      ) : null}
    </div>
    {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
  </div>
);

export const MetricCard = ({ label, value }: { label: string; value: string | number }) => (
  <div className="su-card p-4">
    <div className="text-xs uppercase tracking-wide" style={{ color: "var(--su-text-muted)" }}>
      {label}
    </div>
    <div className="mt-2 text-2xl font-semibold" style={{ color: "var(--su-text)" }}>
      {value}
    </div>
  </div>
);

export const Panel = ({ children, className = "" }: PropsWithChildren<{ className?: string }>) => (
  <section className={`su-card ${className}`}>{children}</section>
);

export const EmptyState = ({ message }: { message: string }) => (
  <div
    className="rounded-xl border p-8 text-center text-sm"
    style={{ borderColor: "var(--su-border)", color: "var(--su-text-muted)", background: "rgba(255,255,255,0.55)" }}
  >
    {message}
  </div>
);
