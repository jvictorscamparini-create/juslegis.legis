import Link from "next/link";
import { DataTable, Section } from "@/components/admin/kit";
import { loadSettingsFor } from "@/lib/admin-data";
import { requireAdmin } from "@/lib/auth";

const FEATURE: Record<string, string> = { assistant: "Assistente", petitions: "Petições", legal_research: "Pesquisa jurídica", documents: "Documentos" };
const nowMs = () => Date.now();
const n = (v: number) => v.toLocaleString("pt-BR");

export default async function UsagePage() {
  const { supabase } = await requireAdmin();
  const now = nowMs();
  const startMonth = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  startMonth.setDate(1);
  startMonth.setHours(0, 0, 0, 0);
  const since30 = new Date(now - 30 * 24 * 3600 * 1000).toISOString();
  const [s, { data: rows }, { data: profiles }] = await Promise.all([
    loadSettingsFor(supabase),
    supabase.from("usage_events").select("user_id,feature,model,input_tokens,output_tokens,created_at").gte("created_at", since30).limit(20000),
    supabase.from("profiles").select("id,email"),
  ]);
  const email = new Map((profiles ?? []).map((p) => [p.id, p.email]));
  const total = (r: { input_tokens: number; output_tokens: number }) => r.input_tokens + r.output_tokens;
  const sum = (from: number) => (rows ?? []).filter((r) => new Date(r.created_at).getTime() >= from).reduce((a, r) => a + total(r), 0);
  const group = (key: (r: NonNullable<typeof rows>[number]) => string) => {
    const m = new Map<string, { tokens: number; calls: number }>();
    for (const r of rows ?? []) {
      const k = key(r);
      const cur = m.get(k) ?? { tokens: 0, calls: 0 };
      m.set(k, { tokens: cur.tokens + total(r), calls: cur.calls + 1 });
    }
    return [...m.entries()].sort((a, b) => b[1].tokens - a[1].tokens);
  };
  const limits = s.ai_limits;

  return (
    <>
      <div>
        <h1 className="h-page">Consumo e custos</h1>
        <p className="sub">Uso da IA pelos assinantes, em tokens (pedaços de texto lidos e escritos pela IA). Últimos 30 dias.</p>
      </div>
      <Section title="Resumo">
        <div className="grid-auto">
          <div className="field">Últimas 24 horas<b style={{ fontSize: 22 }}>{n(sum(now - 24 * 3600 * 1000))}</b></div>
          <div className="field">Últimos 7 dias<b style={{ fontSize: 22 }}>{n(sum(now - 7 * 24 * 3600 * 1000))}</b></div>
          <div className="field">Neste mês<b style={{ fontSize: 22 }}>{n(sum(startMonth.getTime()))}</b></div>
          <div className="field">Pedidos à IA (30 dias)<b style={{ fontSize: 22 }}>{n((rows ?? []).length)}</b></div>
        </div>
        <div style={{ fontSize: 12.5, color: "var(--muted)" }}>
          Limites atuais: {limits.tokens_user_day ? `${n(limits.tokens_user_day)} por pessoa por dia` : "sem limite diário"}, {limits.tokens_user_month ? `${n(limits.tokens_user_month)} por pessoa por mês` : "sem limite mensal"}
          {limits.cost_month_brl ? `, teto de ${limits.cost_month_brl.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} por mês` : ""}. Para mudar, abra <Link className="btn-link" href="/admin/ia?tab=limites">Configurações da IA</Link>. O valor em reais é cobrado pelo fornecedor da IA; confira no painel dele.
        </div>
      </Section>
      <Section title="Por recurso">
        <DataTable cols={["Recurso", "Pedidos", "Tokens"]} rows={group((r) => r.feature).map(([k, v]) => [FEATURE[k] ?? k, n(v.calls), n(v.tokens)])} empty="Nenhum uso nos últimos 30 dias." />
      </Section>
      <Section title="Por modelo">
        <DataTable cols={["Modelo", "Pedidos", "Tokens"]} rows={group((r) => r.model ?? "—").map(([k, v]) => [k, n(v.calls), n(v.tokens)])} empty="Nenhum uso nos últimos 30 dias." />
      </Section>
      <Section title="Quem mais usou" desc="As 10 contas com mais tokens.">
        <DataTable cols={["Conta", "Pedidos", "Tokens"]} rows={group((r) => r.user_id).slice(0, 10).map(([k, v]) => [email.get(k) ?? "Conta removida", n(v.calls), n(v.tokens)])} empty="Nenhum uso nos últimos 30 dias." />
      </Section>
    </>
  );
}
