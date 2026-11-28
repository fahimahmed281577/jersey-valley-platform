import { cn } from "@/lib/cn";

export type AdminBadgeTone = "neutral" | "cyan" | "storm" | "success" | "warning" | "danger";

const toneStyles: Record<AdminBadgeTone, string> = {
  neutral: "border-line bg-bone text-ink",
  cyan: "border-cyan bg-cyan text-storm",
  storm: "border-storm bg-storm text-white",
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
  danger: "border-danger/30 bg-danger/10 text-danger",
};

export type AdminStatusBadgeProps = {
  label: string;
  tone?: AdminBadgeTone;
  className?: string;
};

export function AdminStatusBadge({
  label,
  tone = "neutral",
  className,
}: AdminStatusBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full shrink-0 items-center gap-1.5 rounded-sm border px-2.5 py-0.5 text-left text-2xs font-semibold uppercase leading-snug tracking-[var(--tracking-wide-caps)] break-words [overflow-wrap:anywhere]",
        toneStyles[tone],
        className,
      )}
    >
      {label}
    </span>
  );
}

export default AdminStatusBadge;
