import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "dark" | "outline-light";
export type ButtonSize = "sm" | "md" | "lg";

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-ink hover:brightness-95 focus-visible:ring-accent-text",
  secondary:
    "border border-line-strong text-ink bg-transparent hover:bg-bone hover:border-ink focus-visible:ring-accent-text",
  ghost: "text-ink bg-transparent hover:bg-bone focus-visible:ring-accent-text",
  dark: "bg-storm text-white hover:bg-ink-soft focus-visible:ring-accent-text",
  /* Phase 2 addition: the same control on a Storm Green campaign surface. */
  "outline-light":
    "border border-white/45 bg-transparent text-white hover:bg-white hover:text-storm focus-visible:ring-cyan",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-9 rounded-md px-4 text-sm",
  md: "h-11 rounded-md px-6 text-sm",
  lg: "h-12 rounded-md px-8 text-base",
};

/** Shared control classes so a link can look identical to a button. */
export function buttonClasses({
  variant = "primary",
  size = "md",
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}): string {
  return cn(
    "jv-press inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium tracking-wide focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-accent-text focus-visible:ring-offset-paper disabled:pointer-events-none disabled:opacity-50",
    sizeClasses[size],
    variantClasses[variant],
    className,
  );
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

export function Button({
  variant = "primary",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return <button type={type} className={buttonClasses({ variant, size, className })} {...props} />;
}

export default Button;
