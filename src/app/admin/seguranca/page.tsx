import Link from "next/link";
import { DataTable, ReadOnlyField, Section } from "@/components/admin/kit";
import { loadSettingsFor } from "@/lib/admin-data";
import { requireAdmin } from "@/lib/auth";
import { canStoreSecrets } from "@/lib/secrets";
import SecurityForm from "./SecurityForm";

const ACTIONS: Record<string, string> = {
  "user.role": "Papel alterado",
  "user.status": "Conta bloqueada ou reativada",
  "secret.update": "Chave salva",
  "secret.delete": "Chave removida",
};

export default async function SecurityPage() {
  const { supabase } = await requireAdmin();
  const [s, { data: admins }, { data: events }] = await Promise.all([
    loadSettingsFor(supabase),
    supabase.from("profiles").select("email,status").eq("role", "admin"),
    supabase.from("admin_audit_log").select("action,target,created_at").in("action", Object.keys(ACTIONS)).order("created_at", { ascending: false }).limit(15),
  ]);
  return (
    <>
      <div>
        <h1 className="h-page">Segurança</h1>
        <p className="sub">Manutenção, novos cadastros e um resumo de quem tem acesso ao painel.</p>
      </div>
      <SecurityForm initial={s.security} />
      <Section title="Proteções do servidor" desc="Só leitura.">
        <div className="grid-auto">
          <ReadOnlyField label="Cofre das chaves" value={canStoreSecrets() ? "Ligado: chaves cifradas no servidor" : "Desligado: falta a chave de cifra no servidor"} />
          <ReadOnlyField label="Administradores ativos" value={String((admins ?? []).filter((a) => a.status === "active").length)} />
        </div>
        <div style={{ fontSize: 12.5, color: "var(--muted)" }}>
          Para dar ou tirar o papel de administrador, use <Link className="btn-link" href="/admin/permissoes">Permissões</Link>.
        </div>
      </Section>
      <Section title="Alterações sensíveis recentes" desc="Papéis, bloqueios e chaves. O histórico completo está em Logs.">
        <DataTable
          cols={["Data", "O que mudou", "Alvo"]}
          rows={(events ?? []).map((e) => [new Date(e.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }), ACTIONS[e.action] ?? e.action, e.target ?? "—"])}
          empty="Nenhuma alteração sensível registrada."
        />
      </Section>
    </>
  );
}
