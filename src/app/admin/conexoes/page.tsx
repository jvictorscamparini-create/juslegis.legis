import Link from "next/link";
import { Section, Tabs } from "@/components/admin/kit";
import { loadLastChecks, loadSettingsFor } from "@/lib/admin-data";
import { requireAdmin } from "@/lib/auth";
import { LEGAL_CATEGORIES, LEGAL_CATEGORY_LABELS, PRESETS, toPublic } from "@/lib/connections";
import { loadConnections } from "@/lib/connections-store";
import { OFFICIAL_DOMAINS } from "@/lib/legal-research";
import { canStoreSecrets, secretStatuses, storageProblems, type SecretName } from "@/lib/secrets";
import { AI_PROVIDER_INFO, AI_PROVIDERS, researchProvider, type AiProvider } from "@/lib/settings";
import LegalForm from "../apis/LegalForm";
import { AiQuickCard, ConnectionsPanel, type AiCardInfo } from "./ui";

const TABS: [string, string][] = [["", "Modelos de IA"], ["mcp", "Servidores MCP"], ["apis", "Outras APIs"], ["fontes", "Fontes jurídicas"]];

const AI_DESC: Record<AiProvider, string> = {
  openrouter: "Uma chave só dá acesso a centenas de modelos (GPT, Claude, Gemini, Llama, DeepSeek). Faz a pesquisa em fontes oficiais.",
  openai: "Modelos GPT. Faz a pesquisa em fontes oficiais.",
  anthropic: "Modelos Claude. Faz a pesquisa em fontes oficiais.",
  google: "Modelos Gemini. A pesquisa em fontes oficiais fica com outro fornecedor.",
  compatible: "Groq, DeepSeek, Mistral ou servidor próprio. O endereço da API é informado em Modelos de IA.",
};
const ORDER: AiProvider[] = ["openrouter", "openai", "anthropic", "google", "compatible"];

export default async function ConexoesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab = "" } = await searchParams;
  const { supabase } = await requireAdmin();
  const [s, checks, st, list] = await Promise.all([loadSettingsFor(supabase), loadLastChecks(supabase), secretStatuses(), loadConnections(true)]);
  const canStore = canStoreSecrets();
  const missing = canStore ? [] : storageProblems();
  const of = (kind: "mcp" | "api" | "legal") => list.filter((c) => c.kind === kind).map(toPublic);

  return (
    <>
      <div>
        <h1 className="h-page">Conectar serviços</h1>
        <p className="sub">Cole a chave e clique em salvar: o endereço já vem preenchido e o teste roda na hora. As chaves são cifradas no servidor e nunca aparecem de novo depois de salvas. Cada alteração fica no log.</p>
      </div>
      <Tabs base="/admin/conexoes" current={tab} tabs={TABS} />

      {tab === "" && (
        <Section title="Modelos de IA" desc="Escolha um fornecedor, cole a chave e clique em Salvar e usar. O modelo padrão já vem escolhido; você pode trocar depois em Modelos de IA.">
          <div className="grid-auto" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))" }}>
            {ORDER.filter((p) => AI_PROVIDERS.includes(p)).map((p) => {
              const sec = st[AI_PROVIDER_INFO[p].secret as SecretName];
              const info: AiCardInfo = {
                provider: p,
                label: AI_PROVIDER_INFO[p].label,
                desc: AI_DESC[p],
                example: AI_PROVIDER_INFO[p].example,
                source: sec.source,
                last4: sec.last4,
                active: s.ai_model.provider === p,
                activeModel: s.ai_model.model,
                recommended: p === "openrouter",
              };
              return <AiQuickCard key={p} info={info} canStore={canStore} check={checks.openai ?? null} />;
            })}
          </div>
          <div style={{ fontSize: 12, color: "var(--muted)" }}>
            Pesquisa em fontes oficiais agora usa: <b>{AI_PROVIDER_INFO[researchProvider(s.ai_model)].label}</b>. Para mudar, vá em <Link className="btn-link" href="/admin/ia?tab=modelo">Modelos de IA</Link>.
          </div>
          {!canStore && <div className="alert-err" style={{ fontSize: 12.5 }}>Ainda não dá para guardar chaves por esta tela. Falta no servidor: {missing.join("; ")}.</div>}
        </Section>
      )}

      {tab === "mcp" && (
        <ConnectionsPanel
          kind="mcp"
          title="Servidores MCP cadastrados"
          desc="Servidores MCP dão ferramentas extras à IA do assistente e das petições. Funcionam com OpenRouter, OpenAI, Anthropic e serviços compatíveis (o Google Gemini não usa MCP). Só os ativos são usados. A cobrança das assinaturas não passa por aqui: o banco e as chaves dele ficam em Cobrança e banco."
          connections={of("mcp")}
          presets={PRESETS.mcp}
          canStore={canStore}
          missing={missing}
        />
      )}

      {tab === "apis" && (
        <ConnectionsPanel
          kind="api"
          title="APIs cadastradas"
          desc="Guarde aqui as chaves de outras APIs (consulta processual, serviços jurídicos, etc.) com teste de conexão. As chaves dos modelos de IA ficam na primeira aba."
          connections={of("api")}
          presets={PRESETS.api}
          canStore={canStore}
          missing={missing}
        />
      )}

      {tab === "fontes" && (
        <>
          <LegalForm initial={s.legal} />
          <ConnectionsPanel
            kind="legal"
            title="Sites oficiais extras"
            desc="Sites públicos oficiais somados à pesquisa. Só entram links que respondem e que são desses domínios. Desative para tirar da pesquisa sem apagar."
            connections={of("legal")}
            presets={PRESETS.legal}
            canStore={canStore}
            missing={missing}
          />
          <Section title="Sites oficiais que já vêm prontos" desc="Sempre usados na pesquisa, conforme as fontes ligadas acima.">
            <div>
              {LEGAL_CATEGORIES.map((c) => (
                <div key={c} className="row" style={{ fontSize: 13 }}>
                  <span style={{ width: 130, fontWeight: 600 }}>{LEGAL_CATEGORY_LABELS[c]}</span>
                  <span style={{ flex: 1, color: "var(--muted-2)" }}>{OFFICIAL_DOMAINS[c].join(", ")}</span>
                </div>
              ))}
            </div>
          </Section>
        </>
      )}
    </>
  );
}
