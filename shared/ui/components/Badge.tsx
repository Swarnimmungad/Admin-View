import type { ReactNode } from "react";

export const Badge = ({ children, className = "" }: { children: ReactNode; className?: string }) => {
  return <span className={`su-badge ${className}`}>{children}</span>;
};
