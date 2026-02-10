import type { PropsWithChildren, CSSProperties } from "react";

interface GlassCardProps extends PropsWithChildren {
  className?: string;
  style?: CSSProperties;
}

export function GlassCard({ children, className = "", style }: GlassCardProps) {
  return (
    <section className={`glass glow-hover ${className}`.trim()} style={{ padding: 16, ...style }}>
      {children}
    </section>
  );
}
