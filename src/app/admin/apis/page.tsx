import { ReadOnlyField, SecretEditor, SecretRows, Section, TestButton, TestCard, Tabs } from "@/components/admin/kit";
import { loadLastChecks, loadSettingsFor, loadSecretsPresent, statusLabel } from "@/lib/admin-data";
import { requireAdmin } from "@/lib/auth";
import { isBillingEnabled, resolveMpEnvironment } from "@/lib/env";
import Link from "next/link";
import { AI_PROVIDER_INFO, researchProvider } from "@/lib/settings";
import { loadConnections } from "@/lib/connections-store";
import { canStoreSecrets, secretStatuses, storageProblems } from "@/lib/secrets";
import LegalForm from "./LegalForm";

const TABS: [string, string][] = [["", "Visão geral"], ["openai", "Modelos de IA"], ["mp", "Mercado Pago"], ["mcp", "Servidores MCP"], ["sb", "Supabase"], ["jur", "APIs jurídicas"]];

export default async function ApisPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab = "" } = await searchParams;
  const { supabase } = await requireAdmin();
  const [checks, s] = await Promise.all([loadLastChecks(supabase), loadSettingsFor(supabase)]);
  const sp = await loadSecretsPresent(s);
  const b = isBillingEnabled(s.billing.enabled);
  const st = await secretStatuses();
  const canStore = canStoreSecrets();
  const missing = canStore ? [] : storageProblems();
  const mcpCount = (await loadConnections()).filter((c) => c.kind === "mcp" && c.enabled).length;

  return (
    <>
      <div>
        <h1 className="h-page">Integrações e APIs</h1>
        <p className="sub">Painel exclusivo do Administrador Geral. As chaves são informadas aqui, cifradas no servidor e lidas só pelo backend; depois de salvas nunca são exibidas. Variáveis do servidor (Cloudflare ou Vercel) continuam valendo como alternativa.</p>
      </div>
      <Tabs base="/admin/apis" current={tab} tabs={TABS} />

      {tab === "" && (
        <Section>
          <div className="grid-auto" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))" }}>
            <TestCard service="openai" name={`IA · ${AI_PROVIDER_INFO[s.ai_model.provider].label}`} desc="Modelo de linguagem do assistente e das minutas. Fornecedor escolhido em Modelos de IA." status={statusLabel(checks.openai, sp.ai)} initial={checks.openai ?? null} configureHref="/admin/apis?tab=openai" />
            <TestCard service="mp_test" name="Mercado Pago (teste)" desc="Conta recebedora PJ em sandbox." status={statusLabel(checks.mp_test, sp.mpTest)} initial={checks.mp_test ?? null} configureHref="/admin/apis?tab=mp" />
            <TestCard service="mp_prod" name="Mercado Pago (produção)" desc="Credenciais reais. Teste apenas verifica a conta; não cobra." status={statusLabel(checks.mp_prod, sp.mpProd)} initial={checks.mp_prod ?? null} configureHref="/admin/apis?tab=mp" />
            <TestCard service="mcp" name="Servidores MCP" desc="Ferramentas extras para a IA (Mercado Pago MCP e outros). Cadastre com nome, endereço e chave." status={mcpCount ? `${mcpCount} ativo(s)` : "Nenhum ativo"} initial={null} noTest configureHref="/admin/conexoes?tab=mcp" />
            <TestCard service="supabase" name="Supabase" desc="Autenticação, banco PostgreSQL e arquivos privados." status={statusLabel(checks.supabase, sp.serviceRole)} initial={checks.supabase ?? null} configureHref="/admin/apis?tab=sb" />
            <TestCard service="legal" name="Fontes jurídicas oficiais" desc={`Pesquisa na internet restrita a sites oficiais, feita por ${AI_PROVIDER_INFO[researchProvider(s.ai_model)].label}.`} status={statusLabel(checks.legal, sp.legal)} initial={checks.legal ?? null} configureHref="/admin/apis?tab=jur" />
          </div>
        </Section>
      )}

      {tab === "openai" && (
        <>
          <Section title="Configuração operacional" desc="Fornecedor, modelo, limites e custos são editados em Modelos de IA. Aqui ficam só as chaves.">
            <div className="grid-auto">
              <ReadOnlyField label="Fornecedor ativo" value={AI_PROVIDER_INFO[s.ai_model.provider].label} />
              <ReadOnlyField label="Modelo ativo" value={s.ai_model.model || "Nenhum modelo selecionado"} />
              <ReadOnlyField label="Limite de custo mensal" value={s.ai_limits.cost_month_brl != null ? `R$ ${s.ai_limits.cost_month_brl}` : "Não definido"} />
            </div>
            <TestButton service="openai" label="Testar fornecedor e modelo" initial={checks.openai ?? null} />
          </Section>
          <SecretEditor
            canStore={canStore}
            missing={missing}
            rows={[
              { label: "Chave da OpenAI", kind: "Secreta", ...st.OPENAI_API_KEY },
              { label: "Chave da Anthropic (Claude)", kind: "Secreta", ...st.ANTHROPIC_API_KEY },
              { label: "Chave do Google (Gemini)", kind: "Secreta", ...st.GEMINI_API_KEY },
              { label: "Chave do OpenRouter", kind: "Secreta", ...st.OPENROUTER_API_KEY },
              { label: "Chave do fornecedor compatível", kind: "Secreta", hint: "Para Groq, DeepSeek, Mistral ou servidor próprio. O endereço da API vai em Modelos de IA.", ...st.AI_COMPATIBLE_API_KEY },
            ]}
          />
        </>
      )}

      {tab === "mp" && (
        <>
          <Section title="Configuração operacional" desc="Todos os pagamentos vão para a única conta empresarial PJ do proprietário. Assinantes não configuram gateway.">
            <div className="grid-auto">
              <ReadOnlyField label="Ambiente ativo" value={resolveMpEnvironment(s.billing.environment) === "prod" ? "Produção (dinheiro de verdade)" : "Teste — troque em Mercado Pago > Ambiente"} />
              <ReadOnlyField label="Cobranças" value={b ? "Habilitadas" : "Desabilitadas — ligue em Mercado Pago > Ambiente"} />
              <ReadOnlyField label="Plano mensal padrão" value={s.plan.mp_plan_id ? `Sincronizado (${s.plan.mp_plan_id})` : "Não sincronizado"} />
            </div>
            <TestButton service="mp_test" label="Testar conexão (teste)" initial={checks.mp_test ?? null} />
            <TestButton service="mp_prod" label="Testar conexão (produção)" initial={checks.mp_prod ?? null} />
          </Section>
          <SecretEditor canStore={canStore} missing={missing} rows={[{ label: "Access token (teste)", kind: "Secreta · sandbox", ...st.MP_ACCESS_TOKEN_TEST }, { label: "Access token (produção)", kind: "Secreta · produção", hint: "Só é usado quando o ambiente de produção for escolhido em Mercado Pago > Ambiente.", ...st.MP_ACCESS_TOKEN_PROD }, { label: "Segredo de assinatura do webhook", kind: "Secreta", hint: "O mesmo segredo vale para os avisos de teste e de produção da sua aplicação no Mercado Pago.", ...st.MP_WEBHOOK_SECRET }]} />
        </>
      )}

      {tab === "mcp" && (
        <Section title="Servidores MCP" desc="Os servidores MCP agora são cadastrados em Conectar serviços: nome, endereço e chave, com botão de testar e opção de ativar ou desativar.">
          <div><Link className="btn btn-dark" href="/admin/conexoes?tab=mcp" style={{ fontSize: 12.5, padding: "8px 14px", borderRadius: 9 }}>Abrir Servidores MCP</Link></div>
        </Section>
      )}

      {tab === "sb" && (
        <>
          <Section title="Configuração operacional" desc="Isolamento por RLS obrigatório nas tabelas de dados dos advogados.">
            <TestButton service="supabase" initial={checks.supabase ?? null} />
          </Section>
          <SecretRows rows={[{ name: "NEXT_PUBLIC_SUPABASE_URL / ANON_KEY", kind: "Pública", defined: sp.supabaseUrl }, { name: "SUPABASE_SERVICE_ROLE_KEY", kind: "Secreta", defined: sp.serviceRole }]} />
        </>
      )}

      {tab === "jur" && (
        <>
          <LegalForm initial={s.legal} />
          <Section>
            <Link className="btn-link" href="/admin/conexoes?tab=fontes">Cadastrar outros sites oficiais (tribunais, diários oficiais)</Link>
          </Section>
          <Section>
            <TestButton service="legal" initial={checks.legal ?? null} />
          </Section>
        </>
      )}
    </>
  );
}
