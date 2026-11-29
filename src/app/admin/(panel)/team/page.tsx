import type { Metadata } from "next";
import { AdminAccessDenied } from "@/components/admin/AdminAccessDenied";
import { AdminTeamManager } from "@/components/admin/AdminTeamManager";
import { listAdminModerators } from "@/lib/server/moderators-service";
import { requireAdminPermission } from "@/lib/server/admin/rbac";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Team & Moderators",
};

export default async function AdminTeamPage() {
  const gate = await requireAdminPermission("team:manage");

  if (!gate.allowed) {
    return (
      <AdminAccessDenied
        requiredPermission="team:manage"
        fallbackHref={gate.firstAllowedRoute}
      />
    );
  }

  const listResult = await listAdminModerators();

  return (
    <AdminTeamManager
      initialModerators={listResult.ok ? listResult.moderators : []}
      writesEnabled={gate.writesEnabled}
      dbUnavailableMessage={
        listResult.ok
          ? null
          : "The `public.admin_moderators` table is not reachable yet. Apply supabase/migrations/20261129_phase5_cms_and_moderators.sql in Supabase SQL Editor to enable moderator accounts."
      }
    />
  );
}
