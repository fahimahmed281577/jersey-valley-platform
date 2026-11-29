"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  ASSIGNABLE_MODERATOR_PERMISSIONS,
  MODERATOR_PRESETS,
  PERMISSION_METADATA,
  type AdminModeratorRecord,
  type ModeratorPermission,
} from "@/lib/admin-permissions";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";

export type AdminTeamManagerProps = {
  initialModerators: AdminModeratorRecord[];
  writesEnabled: boolean;
  dbUnavailableMessage?: string | null;
};

export function AdminTeamManager({
  initialModerators,
  writesEnabled,
  dbUnavailableMessage = null,
}: AdminTeamManagerProps) {
  const router = useRouter();
  const [moderators, setModerators] =
    useState<AdminModeratorRecord[]>(initialModerators);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [selectedPermissions, setSelectedPermissions] = useState<
    ModeratorPermission[]
  >([...MODERATOR_PRESETS.order_operator.permissions]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "error" | "success";
    text: string;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [resetPasswordId, setResetPasswordId] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState("");

  function toggleCreatePermission(perm: ModeratorPermission) {
    setSelectedPermissions((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm],
    );
  }

  function applyPreset(key: keyof typeof MODERATOR_PRESETS) {
    setSelectedPermissions([...MODERATOR_PRESETS[key].permissions]);
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (!writesEnabled || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/moderators", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          password,
          permissions: selectedPermissions,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.moderator) {
        setFeedback({
          type: "error",
          text:
            typeof data?.error === "string"
              ? data.error
              : "Could not create moderator account.",
        });
        return;
      }
      setModerators((prev) => [data.moderator, ...prev]);
      setName("");
      setEmail("");
      setPassword("");
      setCreateOpen(false);
      setFeedback({
        type: "success",
        text: `Created moderator "${data.moderator.name}". Share their temporary password securely.`,
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Network error while creating moderator." });
    } finally {
      setSubmitting(false);
    }
  }

  async function patchModerator(
    id: string,
    payload: {
      permissions?: ModeratorPermission[];
      isActive?: boolean;
      newPassword?: string;
    },
    successText: string,
  ) {
    if (!writesEnabled) return;
    setBusyId(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/moderators/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.moderator) {
        setFeedback({
          type: "error",
          text:
            typeof data?.error === "string"
              ? data.error
              : "Could not update moderator.",
        });
        return;
      }
      setModerators((prev) =>
        prev.map((m) => (m.id === id ? data.moderator : m)),
      );
      setFeedback({ type: "success", text: successText });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Network error while updating moderator." });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(mod: AdminModeratorRecord) {
    if (!writesEnabled) return;
    setBusyId(mod.id);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/admin/moderators/${encodeURIComponent(mod.id)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setFeedback({
          type: "error",
          text:
            typeof data?.error === "string"
              ? data.error
              : "Could not delete moderator.",
        });
        return;
      }
      setModerators((prev) => prev.filter((m) => m.id !== mod.id));
      setFeedback({
        type: "success",
        text: `Removed moderator "${mod.name}".`,
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Network error while deleting moderator." });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col justify-between gap-4 rounded-lg border border-line/50 bg-paper p-6 sm:flex-row sm:items-end sm:p-7">
        <div>
          <p className="text-2xs font-semibold uppercase tracking-[var(--tracking-wide-caps)] text-accent-text">
            Owner Exclusive · Granular RBAC
          </p>
          <h1 className="mt-1.5 font-display text-3xl uppercase tracking-tight text-ink sm:text-4xl">
            Team &amp; Moderators
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
            Add moderators with scoped permissions. Suspending an account or
            resetting a password immediately revokes active sessions.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <AdminStatusBadge label="Owner Only" tone="cyan" />
          <button
            type="button"
            data-testid="toggle-create-moderator"
            disabled={!writesEnabled}
            onClick={() => setCreateOpen((prev) => !prev)}
            className="inline-flex h-10 items-center justify-center rounded-md bg-cyan px-4 text-xs font-bold uppercase tracking-[0.06em] text-storm transition-all hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {createOpen ? "Close Form" : "+ Add Moderator"}
          </button>
        </div>
      </header>

      {dbUnavailableMessage ? (
        <div
          role="note"
          className="break-words [overflow-wrap:anywhere] rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm text-ink"
        >
          <strong className="font-semibold">Migration Note:</strong>{" "}
          {dbUnavailableMessage}
        </div>
      ) : null}

      {feedback ? (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={
            feedback.type === "error"
              ? "rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm font-medium text-danger"
              : "rounded-lg border border-storm/40 bg-bone px-4 py-3 text-sm font-medium text-ink"
          }
        >
          {feedback.text}
        </div>
      ) : null}

      {createOpen ? (
        <form
          onSubmit={handleCreate}
          data-testid="create-moderator-form"
          className="rounded-lg border border-storm/40 bg-paper p-5 sm:p-6"
        >
          <h2 className="font-display text-xl uppercase tracking-tight text-ink">
            Create Moderator Account
          </h2>
          <p className="mt-1 text-xs text-muted">
            Password is salted and hashed server-side with scrypt.{" "}
            <code className="font-mono">team:manage</code> is strictly reserved
            for the Owner.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="mod-name"
                className="block text-xs font-bold uppercase tracking-wide text-ink"
              >
                Full Name *
              </label>
              <input
                id="mod-name"
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Tanvir Hasan"
                className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
              />
            </div>

            <div>
              <label
                htmlFor="mod-email"
                className="block text-xs font-bold uppercase tracking-wide text-ink"
              >
                Login Email *
              </label>
              <input
                id="mod-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="moderator@jerseyvalley.com"
                className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
              />
            </div>

            <div>
              <label
                htmlFor="mod-password"
                className="block text-xs font-bold uppercase tracking-wide text-ink"
              >
                Temporary Password *
              </label>
              <input
                id="mod-password"
                type="password"
                required
                minLength={8}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 characters"
                className="mt-1 h-10 w-full rounded-md border border-line-strong bg-white px-3 text-sm text-ink focus:border-accent-text focus:outline-none focus:ring-2 focus:ring-accent-text"
              />
            </div>
          </div>

          <div className="mt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-ink">
                Granular Permissions
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(
                  Object.keys(MODERATOR_PRESETS) as Array<
                    keyof typeof MODERATOR_PRESETS
                  >
                ).map((presetKey) => (
                  <button
                    key={presetKey}
                    type="button"
                    onClick={() => applyPreset(presetKey)}
                    className="rounded border border-line-strong bg-bone/50 px-2.5 py-1 text-[11px] font-semibold text-ink hover:border-storm hover:bg-bone"
                  >
                    Preset: {MODERATOR_PRESETS[presetKey].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {ASSIGNABLE_MODERATOR_PERMISSIONS.map((perm) => {
                const checked = selectedPermissions.includes(perm);
                return (
                  <label
                    key={perm}
                    className="flex cursor-pointer items-start gap-2.5 rounded-md border border-line/50 bg-bone/30 p-3 hover:border-storm/60"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCreatePermission(perm)}
                      className="mt-0.5 h-4 w-4 accent-storm"
                    />
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-ink">
                        {PERMISSION_METADATA[perm].label}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-muted">
                        {PERMISSION_METADATA[perm].description}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="mt-5 flex justify-end gap-2 border-t border-line/35 pt-4">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="inline-flex h-10 items-center justify-center rounded-md border border-line-strong px-4 text-xs font-semibold uppercase text-ink hover:bg-bone"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !writesEnabled}
              className="inline-flex h-10 items-center justify-center rounded-md bg-storm px-5 text-xs font-bold uppercase tracking-wide text-cyan hover:bg-ink-soft disabled:opacity-50"
            >
              {submitting ? "Creating..." : "Create Moderator"}
            </button>
          </div>
        </form>
      ) : null}

      {/* Moderator List */}
      <section
        aria-label="Moderator accounts"
        className="rounded-lg border border-line/50 bg-paper"
      >
        <div className="flex items-center justify-between border-b border-line/40 px-5 py-4 sm:px-6">
          <h2 className="font-display text-xl uppercase tracking-tight text-ink">
            Active &amp; Suspended Moderators ({moderators.length})
          </h2>
        </div>

        {moderators.length === 0 ? (
          <div className="p-6 text-sm text-muted">
            No moderator accounts have been created yet. Use{" "}
            <strong className="text-ink">+ Add Moderator</strong> above to grant
            scoped access to order operators or catalog managers.
          </div>
        ) : (
          <ul className="divide-y divide-line/35">
            {moderators.map((mod) => {
              const isBusy = busyId === mod.id;
              return (
                <li key={mod.id} className="p-5 sm:px-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-sans text-base font-bold text-ink">
                          {mod.name}
                        </p>
                        <AdminStatusBadge
                          label={mod.isActive ? "Active" : "Suspended"}
                          tone={mod.isActive ? "success" : "danger"}
                        />
                      </div>
                      <p className="mt-0.5 font-mono text-xs text-muted">
                        {mod.email}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!writesEnabled || isBusy}
                        onClick={() =>
                          patchModerator(
                            mod.id,
                            { isActive: !mod.isActive },
                            mod.isActive
                              ? `Suspended ${mod.name} (active sessions revoked).`
                              : `Reactivated ${mod.name}.`,
                          )
                        }
                        className="rounded-md border border-line-strong bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-storm disabled:opacity-50"
                      >
                        {mod.isActive ? "Suspend" : "Reactivate"}
                      </button>

                      <button
                        type="button"
                        disabled={!writesEnabled || isBusy}
                        onClick={() => {
                          setResetPasswordId(
                            resetPasswordId === mod.id ? null : mod.id,
                          );
                          setResetPasswordValue("");
                        }}
                        className="rounded-md border border-line-strong bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-storm disabled:opacity-50"
                      >
                        Reset Password
                      </button>

                      <button
                        type="button"
                        disabled={!writesEnabled || isBusy}
                        onClick={() => handleDelete(mod)}
                        className="rounded-md border border-danger/50 bg-white px-3 py-1.5 text-xs font-semibold text-danger hover:bg-danger/10 disabled:opacity-50"
                      >
                        Delete
                      </button>
                    </div>
                  </div>

                  {/* Inline Permission Toggles */}
                  <div className="mt-4 flex flex-wrap gap-2">
                    {ASSIGNABLE_MODERATOR_PERMISSIONS.map((perm) => {
                      const active = mod.permissions.includes(perm);
                      return (
                        <button
                          key={perm}
                          type="button"
                          disabled={!writesEnabled || isBusy}
                          onClick={() => {
                            const nextPerms = active
                              ? mod.permissions.filter((p) => p !== perm)
                              : [...mod.permissions, perm];
                            void patchModerator(
                              mod.id,
                              { permissions: nextPerms },
                              `Updated permissions for ${mod.name}.`,
                            );
                          }}
                          className={
                            active
                              ? "rounded-md bg-storm px-2.5 py-1 text-xs font-semibold text-cyan transition-colors hover:bg-ink-soft disabled:opacity-50"
                              : "rounded-md border border-line/60 bg-bone/40 px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:border-storm hover:text-ink disabled:opacity-50"
                          }
                        >
                          {active ? "✓ " : "+ "}
                          {PERMISSION_METADATA[perm].label}
                        </button>
                      );
                    })}
                  </div>

                  {resetPasswordId === mod.id ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-line/50 bg-bone/40 p-3">
                      <input
                        type="password"
                        minLength={8}
                        value={resetPasswordValue}
                        onChange={(e) => setResetPasswordValue(e.target.value)}
                        placeholder="New temporary password (min 8 chars)"
                        className="h-9 flex-1 rounded-md border border-line-strong bg-white px-3 text-xs text-ink"
                      />
                      <button
                        type="button"
                        disabled={resetPasswordValue.length < 8 || isBusy}
                        onClick={() => {
                          void patchModerator(
                            mod.id,
                            { newPassword: resetPasswordValue },
                            `Password reset for ${mod.name} (existing sessions revoked).`,
                          );
                          setResetPasswordId(null);
                          setResetPasswordValue("");
                        }}
                        className="inline-flex h-9 items-center rounded-md bg-storm px-3.5 text-xs font-bold text-cyan disabled:opacity-50"
                      >
                        Save New Password
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

export default AdminTeamManager;
