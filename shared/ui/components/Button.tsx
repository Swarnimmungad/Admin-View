import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary";

export const Button = ({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) => {
  return (
    <button
      className={`su-btn ${variant === "primary" ? "su-btn-primary" : "su-btn-secondary"} ${className}`}
      {...props}
    />
  );
};
