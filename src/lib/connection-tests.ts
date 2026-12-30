import "server-only";
import type { MpEnvironment } from "@/lib/env";
import { getAiKey, getMpWebhookSecret, getOpenAiKey } from "@/lib/secrets";
import { compatibleBaseUrl, generate } from "@/lib/ai";
import { AI_PROVIDER_INFO, DEFAULT_SETTINGS, researchModel, researchProvider, type Settings } from "@/lib/settings";
import { extraLegalDomains } from "@/lib/connections-store";
import { mpRequest } from "@/lib/mercadopago";
import { testInterConnection } from "@/lib/inter";
import { createAdminClient } from "@/lib/supabase/admin";
import { searchOfficialLegalSources } from "@/lib/legal-research";
import { testMcpServer } from "@/lib/mcp-client";
import type { Connection } from "@/lib/connections";

// Testes de conexão reais: cada um chama o serviço de verdade e só reporta sucesso se ele responder.

export type CheckResult = { ok: boolean; detail: string };
export const SERVICES = ["openai", "mp_test", "mp_prod", "supabase", "legal", "inter_test", "inter_prod"] as const;
export type Service = (typeof SERVICES)[number];

export function isService(s: string): s is Service {
  return (SERVICES as readonly string[]).includes(s);
}

export async function testOpenAI(configuredModel: string, fetchImpl: typeof fetch = fetch): Promise<CheckResult> {
  const key = await getOpenAiKey();
  if (!key) return { ok: false, detail: "Chave da OpenAI não definida (informe em Integrações e APIs)." };
  try {
    const res = await fetchImpl("https://api.openai.com/v1/models", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 401) return { ok: false, detail: "Credencial recusada pela OpenAI (401)." };
    if (!res.ok) return { ok: false, detail: `OpenAI respondeu HTTP ${res.status}.` };
    const data = (await res.json()) as { data?: { id: string }[] };
    const ids = (data.data ?? []).map((m) => m.id);
    if (configuredModel && !ids.includes(configuredModel)) {
      return { ok: false, detail: `Credencial válida, mas o modelo "${configuredModel}" não está disponível para ela.` };
    }
    return {
      ok: true,
      detail: configuredModel
        ? `Credencial válida. Modelo "${configuredModel}" disponível.`
        : `Credencial válida (${ids.length} modelos acessíveis). Nenhum modelo selecionado ainda.`,
    };
  } catch {
    return { ok: false, detail: "Não foi possível contatar a OpenAI." };
  }
}

/** Teste real do fornecedor de IA escolhido: pede uma resposta curta ao modelo configurado. */
export async function testAi(config: Settings["ai_model"], fetchImpl: typeof fetch = fetch): Promise<CheckResult> {
  const label = AI_PROVIDER_INFO[config.provider].label;
  if (!(await getAiKey(config.provider))) return { ok: false, detail: `Chave de ${label} não definida (informe em Integrações e APIs).` };
  if (!config.model) return { ok: false, detail: "Escolha um modelo em Modelos de IA para testar." };
  if (config.provider === "compatible" && !compatibleBaseUrl(config.base_url)) {
    return { ok: false, detail: "Informe o endereço da API (https://...) do fornecedor compatível." };
  }
  const result = await generate({
    config: { ...config, temperature: 0, max_output_tokens: 16 },
    input: [{ role: "user", content: [{ type: "input_text", text: "Responda apenas: OK." }] }],
    fetchImpl,
  });
  return result.ok
    ? { ok: true, detail: `${label} respondeu usando o modelo "${result.model}".` }
    : {
        ok: false,
        detail: result.providerStatus
          ? `${result.message} Resposta do fornecedor: HTTP ${result.providerStatus}${result.providerMessage ? ` (${result.providerMessage})` : ""}.`
          : result.message,
      };
}

/** Compatibilidade com o teste antigo, só OpenAI. */
export async function testOpenAIResponses(configuredModel: string, fetchImpl: typeof fetch = fetch): Promise<CheckResult> {
  return testAi({ ...DEFAULT_SETTINGS.ai_model, provider: "openai", model: configuredModel }, fetchImpl);
}

export async function testMercadoPago(env: MpEnvironment, fetchImpl: typeof fetch = fetch): Promise<CheckResult> {
  const res = await mpRequest<{ id: number; nickname?: string; site_id?: string }>(env, "/users/me", {}, fetchImpl);
  if (!res.ok) {
    return { ok: false, detail: res.status ? `Mercado Pago respondeu HTTP ${res.status}: ${res.message}` : res.message };
  }
  const warn = (await getMpWebhookSecret()) ? "" : " Atenção: segredo do webhook do Mercado Pago não definido — webhooks serão rejeitados.";
  return { ok: true, detail: `Conta conectada (${res.data.nickname ?? res.data.id}, ${res.data.site_id ?? "?"}).${warn}` };
}

export async function testSupabase(): Promise<CheckResult> {
  const admin = createAdminClient();
  if (!admin) {
    return {
      ok: false,
      detail: "NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY ou SUPABASE_SERVICE_ROLE_KEY não definidas.",
    };
  }
  const { error } = await admin.from("admin_settings").select("key", { count: "exact", head: true });
  if (error) return { ok: false, detail: `Schema não encontrado (${error.message}). Aplique a migração.` };
  const users = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
  if (users.error) return { ok: false, detail: `Auth respondeu com erro: ${users.error.message}` };
  const { data: bucket } = await admin.storage.getBucket("user-files");
  if (!bucket) return { ok: false, detail: "Banco e Auth respondendo, mas o bucket privado user-files não existe." };
  return { ok: true, detail: "Banco, Auth e armazenamento privado respondendo." };
}

export async function testLegal(config: Settings["ai_model"]): Promise<CheckResult> {
  const configuredModel = researchModel(config);
  const provider = researchProvider(config);
  const label = AI_PROVIDER_INFO[provider].label;
  if (!(await getAiKey(provider))) return { ok: false, detail: `A pesquisa em fontes oficiais usa ${label}: informe a chave desse fornecedor em Integrações e APIs.` };
  if (!configuredModel) return { ok: false, detail: `Informe o modelo de ${label} para a pesquisa oficial em Modelos de IA.` };
  const result = await searchOfficialLegalSources({
    provider,
    extraDomains: await extraLegalDomains(),
    model: configuredModel,
    topic: "Lei nº 8.078 de 1990 Código de Defesa do Consumidor",
    petitionType: "pesquisa de integração",
    area: "Direito do consumidor",
    categories: ["legislation"],
  });
  if (!result.ok) {
    return {
      ok: false,
      detail: result.code === "no_sources"
        ? "A pesquisa não retornou links oficiais válidos."
        : `A pesquisa oficial via ${label} falhou (${result.code}).`,
    };
  }
  return { ok: true, detail: `${label}: ${result.sources.length} fonte(s) oficial(is) encontradas e com URL respondendo.` };
}

export async function runCheck(service: Service, config: Settings["ai_model"]): Promise<CheckResult> {
  switch (service) {
    case "openai":
      return testAi(config);
    case "mp_test":
      return testMercadoPago("test");
    case "mp_prod":
      return testMercadoPago("prod");
    case "supabase":
      return testSupabase();
    case "legal":
      return testLegal(config);
    case "inter_test":
    case "inter_prod": {
      const r = await testInterConnection(service === "inter_prod" ? "prod" : "test");
      return r.ok ? { ok: true, detail: r.data } : { ok: false, detail: r.message };
    }
  }
}

/** Teste de uma conexão cadastrada no painel (servidor MCP, API ou fonte jurídica). */
export async function testConnection(c: Connection, secret: string | null, fetchImpl: typeof fetch = fetch): Promise<CheckResult> {
  if (c.kind === "mcp") return testMcpServer({ id: c.id, name: c.name, url: c.url, token: secret }, fetchImpl);
  const url = c.kind === "legal" ? `https://${c.url}/` : c.url;
  const headers: Record<string, string> = { "User-Agent": "JusLegis/1.0 (verificacao de conexao)" };
  if (c.kind === "api" && secret) headers[c.header || "Authorization"] = `${c.prefix ?? ""}${secret}`;
  let res: Response;
  try {
    res = await fetchImpl(url, { method: "GET", headers, redirect: "follow", signal: AbortSignal.timeout(12_000) });
  } catch {
    return { ok: false, detail: "Não foi possível contatar o endereço." };
  }
  await res.body?.cancel().catch(() => {});
  if (c.kind === "legal") {
    return res.status < 400
      ? { ok: true, detail: `Site oficial respondendo (HTTP ${res.status}). Entra na pesquisa em fontes oficiais.` }
      : { ok: false, detail: `O site respondeu HTTP ${res.status}. Alguns tribunais bloqueiam robôs; a pesquisa ainda pode encontrar páginas dele.` };
  }
  if (res.status === 401 || res.status === 403) return { ok: false, detail: `Chave recusada pela API (HTTP ${res.status}).` };
  if (res.status === 404) return { ok: false, detail: "A API respondeu 404: confira o endereço." };
  if (res.status >= 500) return { ok: false, detail: `A API está com erro (HTTP ${res.status}).` };
  return { ok: true, detail: `A API respondeu (HTTP ${res.status}).` };
}
