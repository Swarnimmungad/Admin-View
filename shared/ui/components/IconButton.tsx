import type { ButtonHTMLAttributes } from "react";

export const IconButton = ({ className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) => {
  return (
    <button
      className={`su-btn su-btn-secondary ${className}`}
      style={{ width: 36, height: 36, padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
      {...props}
    />
  );
};
