import WorkspaceShell from "@/components/workspace/WorkspaceShell";
import { isAdminProfile, requireUser } from "@/lib/auth";
import { loadAccess } from "@/lib/runtime";

export const dynamic = "force-dynamic";

const PLAN_LABEL = { admin: "Administrador", subscription: "Assinatura ativa", trial: "Teste gratuito", expired: "Teste encerrado" } as const;

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user, profile } = await requireUser();
  const access = await loadAccess(supabase, user.id);

  return (
    <WorkspaceShell user={{ email: user.email ?? "", isAdmin: isAdminProfile(profile), planLabel: PLAN_LABEL[access.kind] }}>
      {children}
    </WorkspaceShell>
  );
}
