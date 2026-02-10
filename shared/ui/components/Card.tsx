import type { ReactNode } from "react";

export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => {
  return <section className={`su-card ${className}`}>{children}</section>;
};
