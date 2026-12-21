import Link from "next/link";
import { DataTable, Section } from "@/components/admin/kit";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

const SERVICES: [string, string, string][] = [
  ["openai", "Inteligência artificial", "/admin/conexoes"],
  ["legal", "Pesquisa em fontes oficiais", "/admin/conexoes?tab=fontes"],
  ["mp_test", "Mercado Pago (teste)", "/admin/apis?tab=mp"],
  ["mp_prod", "Mercado Pago (produção)", "/admin/apis?tab=mp"],
  ["supabase", "Banco de dados", "/admin/apis?tab=sb"],
];
const ERROR_LABEL: Record<string, string> = {
  blocked: "Bloqueado por regra de acesso (teste, plano ou limite)",
  not_configured: "IA não configurada",
  no_model: "Modelo de IA não escolhido",
  auth: "Chave da IA recusada",
  model: "Modelo de IA indisponível",
  quota: "Crédito ou cota da IA esgotados",
  upstream: "Erro no serviço de IA",
  network: "Falha de conexão com a IA",
};
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600 * 1000).toISOString();
const when = (d: string) => new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });

export default async function MonitoringPage() {
  const { supabase } = await requireAdmin();
  // Mensagens só são lidas pelo dono; aqui o servidor conta todas, sem ler o conteúdo.
  const db = createAdminClient() ?? supabase;
  const since = hoursAgo(24);
  const [{ data: checks }, { data: hooks }, errors, answers, { data: lastErrors }] = await Promise.all([
    supabase.from("integration_checks").select("service,ok,detail,created_at").order("created_at", { ascending: false }).limit(100),
    supabase.from("webhook_events").select("type,result,signature_valid,created_at").order("created_at", { ascending: false }).limit(10),
    db.from("messages").select("id", { count: "exact", head: true }).eq("role", "assistant").eq("status", "error").gte("created_at", since),
    db.from("messages").select("id", { count: "exact", head: true }).eq("role", "assistant").gte("created_at", since),
    db.from("messages").select("error_code,created_at").eq("role", "assistant").eq("status", "error").order("created_at", { ascending: false }).limit(5),
  ]);
  const last = new Map<string, { ok: boolean; detail: string; created_at: string }>();
  for (const c of checks ?? []) if (!last.has(c.service)) last.set(c.service, c);

  return (
    <>
      <div>
        <h1 className="h-page">Monitoramento</h1>
        <p className="sub">Como estão os serviços ligados ao JusLegis, pelo último teste feito no painel e pelo uso das últimas 24 horas.</p>
      </div>
      <Section title="Serviços" desc="Resultado do último teste de cada serviço. Para testar de novo, abra o serviço.">
        <DataTable
          cols={["Serviço", "Situação", "Último teste", "Detalhe", ""]}
          rows={SERVICES.map(([key, label, href]) => {
            const c = last.get(key);
            return [
              label,
              !c ? "Nunca testado" : c.ok ? <span key="s" className="tag tag-ok">Funcionando</span> : <span key="s" className="tag" style={{ background: "var(--red-bg)", color: "var(--red)" }}>Com falha</span>,
              c ? when(c.created_at) : "—",
              <span key="d" style={{ fontSize: 12.5, color: "var(--muted)" }}>{c?.detail ?? "—"}</span>,
              <Link key="l" className="btn-link" href={href}>Abrir</Link>,
            ];
          })}
          empty=""
        />
      </Section>
      <Section title="Respostas da IA nas últimas 24 horas">
        <div className="grid-auto">
          <div className="field">Respostas<b style={{ fontSize: 22 }}>{answers.count ?? 0}</b></div>
          <div className="field">Com erro<b style={{ fontSize: 22, color: (errors.count ?? 0) > 0 ? "var(--red)" : undefined }}>{errors.count ?? 0}</b></div>
        </div>
        <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Os cinco erros mais recentes, de qualquer data.</div>
        <DataTable cols={["Quando", "Motivo do erro"]} rows={(lastErrors ?? []).map((e) => [when(e.created_at), e.error_code ? (ERROR_LABEL[e.error_code] ?? e.error_code) : "—"])} empty="Nenhum erro registrado." />
      </Section>
      <Section title="Avisos recebidos do Mercado Pago" desc="Os 10 mais recentes. O histórico completo está em Mercado Pago > Webhooks.">
        <DataTable
          cols={["Quando", "Tipo", "Assinatura conferida", "Resultado"]}
          rows={(hooks ?? []).map((h) => [when(h.created_at), h.type ?? "—", h.signature_valid ? "Sim" : "Não", h.result ?? "—"])}
          empty="Nenhum aviso recebido ainda."
        />
      </Section>
    </>
  );
}
