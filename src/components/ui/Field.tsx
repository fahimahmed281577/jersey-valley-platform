import type { InputHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

export type FieldProps = {
  id?: string;
  name?: string;
  label: string;
  error?: string;
  hint?: ReactNode;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "name" | "aria-describedby" | "aria-invalid">;

export function Field({ id, label, error, hint, className, ...props }: FieldProps) {
  const inputId = id ?? props.name ?? label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;

  return (
    <div className={cn("flex w-full flex-col gap-1.5", className)}>
      <label htmlFor={inputId} className="text-sm font-medium text-ink">
        {label}
      </label>
      <input
        id={inputId}
        name={props.name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : hint ? hintId : undefined}
        className={cn(
          "jv-input h-11 rounded-md border bg-white px-3 text-base text-ink placeholder:text-placeholder focus:outline-none focus:ring-2",
          error
            ? "border-danger focus:border-danger focus:ring-danger/40"
            : "border-line-strong focus:border-accent-text focus:ring-accent-text",
        )}
        {...props}
      />
      {error ? (
        <p id={errorId} role="alert" className="jv-feedback-enter text-sm font-medium text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export default Field;