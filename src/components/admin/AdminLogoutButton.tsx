"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/cn";

export type AdminLogoutButtonProps = {
  variant?: "sidebar" | "compact";
  className?: string;
};

export function AdminLogoutButton({
  variant = "sidebar",
  className,
}: AdminLogoutButtonProps) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleLogout() {
    if (submitting) return;
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/admin/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
        },
      });

      if (!response.ok) {
        setErrorMessage("Sign-out could not be completed. Please try again.");
        setSubmitting(false);
        return;
      }

      router.replace("/admin/login");
      router.refresh();
    } catch {
      setErrorMessage("Network error while signing out. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <button
        type="button"
        onClick={handleLogout}
        disabled={submitting}
        aria-busy={submitting}
        className={cn(
          "inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan disabled:pointer-events-none disabled:opacity-60",
          variant === "sidebar"
            ? "h-10 w-full border border-white/20 bg-white/5 px-4 text-sm text-white hover:border-cyan hover:bg-cyan hover:text-storm"
            : "h-9 border border-white/25 bg-transparent px-3 text-xs uppercase tracking-wider text-white hover:border-cyan hover:bg-cyan hover:text-storm",
        )}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4 shrink-0"
        >
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
        <span>{submitting ? "Signing Out..." : "Sign Out"}</span>
      </button>
      {errorMessage ? (
        <p role="alert" className="text-xs leading-snug text-cyan">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}

export default AdminLogoutButton;
