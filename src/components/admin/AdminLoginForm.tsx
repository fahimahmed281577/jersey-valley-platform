"use client";

import { type FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";

export type AdminLoginFormProps = {
  adminConfigured: boolean;
};

type LoginErrorKind =
  | "invalid_credentials"
  | "not_configured"
  | "csrf_rejected"
  | "rate_limited"
  | "generic";

function parseRetryAfterHeader(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const seconds = Number(trimmed);
  if (!Number.isSafeInteger(seconds) || seconds <= 0) return null;
  return seconds;
}

export function AdminLoginForm({ adminConfigured }: AdminLoginFormProps) {
  const router = useRouter();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorKind, setErrorKind] = useState<LoginErrorKind | null>(
    adminConfigured ? null : "not_configured",
  );
  const [fieldMessage, setFieldMessage] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(0);
  const [rateLimitedWithoutDuration, setRateLimitedWithoutDuration] =
    useState(false);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;

    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const isLockedByCooldown = cooldownSeconds > 0;
  const isSubmitDisabled =
    !adminConfigured || submitting || isLockedByCooldown;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitDisabled) return;

    setFieldMessage(null);
    setErrorKind(null);
    setRateLimitedWithoutDuration(false);

    if (username.length === 0 || password.length === 0) {
      setFieldMessage("Enter both your operator username and password.");
      return;
    }

    if (username.length > 200 || password.length > 200) {
      setFieldMessage("Credentials exceed the maximum allowed length.");
      return;
    }

    setSubmitting(true);

    try {
      const response = await fetch("/api/admin/login", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          username,
          password,
        }),
      });

      if (response.ok) {
        setPassword("");
        setSubmitting(false);
        router.replace("/admin");
        return;
      }

      if (response.status === 401) {
        setPassword("");
        setErrorKind("invalid_credentials");
        setSubmitting(false);
        return;
      }

      if (response.status === 429) {
        setPassword("");
        const retrySeconds = parseRetryAfterHeader(
          response.headers.get("retry-after"),
        );
        setErrorKind("rate_limited");
        if (retrySeconds !== null) {
          setCooldownSeconds(retrySeconds);
          setRateLimitedWithoutDuration(false);
        } else {
          setCooldownSeconds(0);
          setRateLimitedWithoutDuration(true);
        }
        setSubmitting(false);
        return;
      }

      if (response.status === 503) {
        setPassword("");
        setErrorKind("not_configured");
        setSubmitting(false);
        return;
      }

      if (response.status === 403) {
        setPassword("");
        setErrorKind("csrf_rejected");
        setSubmitting(false);
        return;
      }

      setPassword("");
      setErrorKind("generic");
      setSubmitting(false);
    } catch {
      setPassword("");
      setErrorKind("generic");
      setSubmitting(false);
    }
  }

  function renderAlertMessage(): string | null {
    if (fieldMessage) return fieldMessage;

    if (isLockedByCooldown) {
      const minutes = Math.floor(cooldownSeconds / 60);
      const seconds = cooldownSeconds % 60;
      const formatted =
        minutes > 0
          ? `${minutes}m ${String(seconds).padStart(2, "0")}s`
          : `${seconds}s`;
      return `Too many sign-in attempts. Please wait ${formatted} before trying again.`;
    }

    if (errorKind === "rate_limited" && rateLimitedWithoutDuration) {
      return "Too many sign-in attempts. Please wait before trying again.";
    }

    if (errorKind === "invalid_credentials") {
      return "Invalid username or password.";
    }

    if (errorKind === "not_configured") {
      return "Admin panel is not configured on this server. Access remains locked until setup is complete.";
    }

    if (errorKind === "csrf_rejected") {
      return "Sign-in request was rejected by origin security verification. Reload the page from the trusted origin and try again.";
    }

    if (errorKind === "generic") {
      return "Unable to complete sign-in right now. Please try again.";
    }

    return null;
  }

  const alertMessage = renderAlertMessage();

  return (
    <form
      onSubmit={handleSubmit}
      method="post"
      noValidate
      className="flex flex-col gap-5"
      aria-label="Admin operator sign-in"
    >
      {alertMessage ? (
        <div
          role="alert"
          aria-live="polite"
          className="rounded-md border border-danger/35 bg-danger/10 px-4 py-3 text-sm font-medium leading-snug text-danger"
        >
          {alertMessage}
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="admin-username"
          className="text-sm font-semibold text-ink"
        >
          Username or Email
        </label>
        <input
          id="admin-username"
          name="username"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          maxLength={200}
          required
          disabled={!adminConfigured || submitting || isLockedByCooldown}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="Enter username or email"
          className="h-11 w-full rounded-md border border-line-strong bg-white px-3.5 text-base text-ink placeholder:text-placeholder focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text disabled:cursor-not-allowed disabled:bg-bone disabled:opacity-65"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="admin-password"
          className="text-sm font-semibold text-ink"
        >
          Password
        </label>
        <div className="relative flex items-center">
          <input
            id="admin-password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            maxLength={200}
            required
            disabled={!adminConfigured || submitting || isLockedByCooldown}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password"
            className="h-11 w-full rounded-md border border-line-strong bg-white pl-3.5 pr-20 text-base text-ink placeholder:text-placeholder focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text disabled:cursor-not-allowed disabled:bg-bone disabled:opacity-65"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            disabled={!adminConfigured || submitting || isLockedByCooldown}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            className="absolute right-2 inline-flex h-8 items-center justify-center rounded-sm px-2.5 text-xs font-semibold uppercase tracking-wider text-ink transition-colors hover:bg-bone focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-text disabled:pointer-events-none disabled:opacity-50"
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
      </div>

      <Button
        type="submit"
        variant="primary"
        size="lg"
        disabled={isSubmitDisabled}
        aria-busy={submitting}
        className="mt-1 w-full font-semibold uppercase tracking-wider"
      >
        {submitting
          ? "Verifying..."
          : isLockedByCooldown
            ? `Locked (${cooldownSeconds}s)`
            : "Sign In to Console"}
      </Button>
    </form>
  );
}

export default AdminLoginForm;
