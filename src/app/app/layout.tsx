import WorkspaceShell from "@/components/workspace/WorkspaceShell";
import { isAdminProfile, requireUser } from "@/lib/auth";
import { loadAccess } from "@/lib/runtime";
import { brandName } from "@/lib/site-config";

export const dynamic = "force-dynamic";

const PLAN_LABEL = { admin: "Administrador", subscription: "Assinatura ativa", trial: "Teste gratuito", expired: "Teste encerrado" } as const;

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user, profile } = await requireUser();
  const [access, brand] = await Promise.all([loadAccess(supabase, user.id), brandName()]);

  return (
    <WorkspaceShell brand={brand} user={{ email: user.email ?? "", isAdmin: isAdminProfile(profile), planLabel: PLAN_LABEL[access.kind] }}>
      {children}
    </WorkspaceShell>
  );
}
