import { DataTable, Section } from "@/components/admin/kit";
import { requireAdmin } from "@/lib/auth";
import RoleButton from "./RoleButton";

export default async function PermissionsPage() {
  const { supabase, user } = await requireAdmin();
  const { data } = await supabase.from("profiles").select("id,email,role,status,created_at").order("role", { ascending: true }).order("created_at", { ascending: true }).limit(300);
  return (
    <>
      <div>
        <h1 className="h-page">Permissões</h1>
        <p className="sub">Quem pode entrar neste painel. A mudança vale na próxima página que a pessoa abrir.</p>
      </div>
      <Section title="O que cada papel pode fazer">
        <div className="row" style={{ fontSize: 13.5 }}><span style={{ flex: 1 }}><b>Administrador</b>: tudo do workspace, mais este painel inteiro (chaves, Mercado Pago, usuários, configurações).</span></div>
        <div className="row" style={{ fontSize: 13.5 }}><span style={{ flex: 1 }}><b>Usuário</b>: só o próprio workspace (assistente, petições, documentos e assinatura).</span></div>
      </Section>
      <Section title="Pessoas">
        <DataTable
          cols={["E-mail", "Papel", "Situação", ""]}
          rows={(data ?? []).map((p) => [
            p.email,
            p.role === "admin" ? <span key="r" className="tag tag-ok">Administrador</span> : "Usuário",
            p.status === "active" ? "Ativa" : "Bloqueada",
            p.id === user.id ? <span key="v" style={{ fontSize: 12, color: "var(--muted)" }}>Você</span> : <RoleButton key="b" id={p.id} email={p.email} role={p.role} />,
          ])}
          empty="Nenhuma conta encontrada."
        />
      </Section>
    </>
  );
}
