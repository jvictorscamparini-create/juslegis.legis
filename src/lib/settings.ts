import { z } from "zod";

// Configurações administrativas persistidas em public.admin_settings (uma linha por chave).

/** Nome padrão do produto, usado enquanto o painel não tiver outro. */
export const DEFAULT_SITE_NAME = "JusLegis";

/** Bancos que podem receber as assinaturas. */
export const BILLING_PROVIDERS = ["mercadopago", "inter"] as const;
export type BillingProvider = (typeof BILLING_PROVIDERS)[number];
export const BILLING_PROVIDER_LABELS: Record<BillingProvider, string> = { mercadopago: "Mercado Pago", inter: "Banco Inter" };

/** Confere os dígitos verificadores de um CNPJ (aceita com ou sem pontuação). */
export function isValidCnpj(value: string): boolean {
  const d = value.replace(/\D/g, "");
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const digit = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + w * Number(d[i]), 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return digit(12) === Number(d[12]) && digit(13) === Number(d[13]);
}

/** 12345678000195 → 12.345.678/0001-95 */
export function formatCnpj(value: string): string {
  const d = value.replace(/\D/g, "");
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12, 14)}`;
}

const optInt = z.number().int().positive().nullable();
const optMoney = z.number().nonnegative().nullable();

export const FEATURE_KEYS = [
  "assistant",
  "petitions",
  "documents",
  "process_lookup",
  "legislation",
  "case_law",
  "agenda_files",
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

export const FEATURE_LABELS: Record<FeatureKey, [string, string]> = {
  assistant: ["Assistente jurídico", "Conversa e pesquisa de fundamentos"],
  petitions: ["Criação de petições", "Editor e geração de minutas"],
  documents: ["Análise de documentos", "Resumo e extração com referência ao trecho"],
  process_lookup: ["Consulta processual", "Depende de fornecedor autorizado"],
  legislation: ["Pesquisa legislativa", "Depende de fonte jurídica verificada"],
  case_law: ["Jurisprudência", "Depende de fonte jurídica verificada"],
  agenda_files: ["Agenda e arquivos", "Organização do advogado"],
};

/** Fornecedores que fazem a pesquisa em fontes oficiais (busca na internet restrita a domínios oficiais). */
export const RESEARCH_PROVIDERS = ["openai", "openrouter", "anthropic"] as const;
export type ResearchProvider = (typeof RESEARCH_PROVIDERS)[number];

/** Fornecedores de IA aceitos no painel. */
export const AI_PROVIDERS = ["openai", "anthropic", "google", "openrouter", "compatible"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const AI_PROVIDER_INFO: Record<AiProvider, { label: string; example: string; secret: string }> = {
  openai: { label: "OpenAI (ChatGPT)", example: "gpt-4o-mini", secret: "OPENAI_API_KEY" },
  anthropic: { label: "Anthropic (Claude)", example: "claude-sonnet-4-5", secret: "ANTHROPIC_API_KEY" },
  google: { label: "Google (Gemini)", example: "gemini-2.5-flash", secret: "GEMINI_API_KEY" },
  openrouter: { label: "OpenRouter (centenas de modelos)", example: "openai/gpt-4o-mini", secret: "OPENROUTER_API_KEY" },
  compatible: { label: "Outro compatível com a OpenAI", example: "deepseek-chat", secret: "AI_COMPATIBLE_API_KEY" },
};

const featuresSchema = z.object(
  Object.fromEntries(FEATURE_KEYS.map((k) => [k, z.boolean()])) as Record<FeatureKey, z.ZodBoolean>,
);

export const settingsSchemas = {
  ai_model: z.object({
    provider: z.enum(AI_PROVIDERS),
    model: z.string().trim().max(200),
    /** Endereço da API, só para o fornecedor "compatível com OpenAI" (Groq, DeepSeek, Mistral, servidor próprio etc.). */
    base_url: z.string().trim().max(300).default(""),
    /** Fornecedor da pesquisa em fontes oficiais. Vazio = o fornecedor principal, se ele pesquisar; senão OpenAI. */
    research_provider: z.enum(["", ...RESEARCH_PROVIDERS]).default(""),
    /** Modelo da pesquisa em fontes oficiais. Vazio = o modelo principal, quando o fornecedor é o mesmo. */
    research_model: z.string().trim().max(200).default(""),
    temperature: z.number().min(0).max(1),
    max_output_tokens: optInt,
  }),
  ai_limits: z.object({
    tokens_user_day: optInt,
    tokens_user_month: optInt,
    cost_month_brl: optMoney,
    alert_pct: z.number().int().min(1).max(100),
  }),
  features: featuresSchema,
  plan: z.object({
    price_brl: optMoney,
    tokens_month: optInt,
    renewal: z.enum(["auto", "man"]),
    available: z.boolean(),
    mp_plan_id: z.string().nullable(),
    /** ID do mesmo plano no ambiente de produção (cada ambiente do Mercado Pago tem o seu). */
    mp_plan_id_prod: z.string().nullable().default(null),
    features: featuresSchema,
  }),
  trial: z.object({
    days: z.number().int().min(0).max(90),
    ai_requests: optInt,
    documents: optInt,
    petitions: optInt,
    max_tokens: optInt,
    on_expire: z.enum(["block", "view"]),
  }),
  billing: z.object({
    /** Banco que recebe as assinaturas. */
    provider: z.enum(BILLING_PROVIDERS).default("mercadopago"),
    /** Libera a criação de cobranças (checkout) pelo painel. A variável BILLING_ENABLED=true também libera. */
    enabled: z.boolean().default(false),
    /** Ambiente do Mercado Pago em uso. Produção cobra dinheiro de verdade. */
    environment: z.enum(["test", "prod"]).default("test"),
    /** Quando o ambiente foi trocado pela última vez (marcado pelo servidor). */
    environment_changed_at: z.string().nullable().default(null),
  }),
  /** Dados da conta do Banco Inter que recebe o Pix Automático. Não são segredos. */
  inter: z.object({
    pix_key: z.string().trim().max(77).default(""),
    agencia: z.string().trim().regex(/^\d{0,5}$/, "Agência: só números").default(""),
    conta: z.string().trim().regex(/^\d{0,13}$/, "Conta: só números, com o dígito e sem traço").default(""),
  }),
  /** Configurações gerais do site. */
  general: z.object({
    /** Nome do produto, mostrado em todo o site, nos e-mails da cobrança e nos termos. */
    site_name: z.string().trim().min(2, "Use pelo menos 2 letras").max(40).default(DEFAULT_SITE_NAME),
    /** Dados da empresa que vende o serviço. Aparecem nos termos de uso e na política de privacidade. */
    company_name: z.string().trim().max(160).default(""),
    company_cnpj: z
      .string()
      .trim()
      .refine((v) => v === "" || isValidCnpj(v), "CNPJ inválido. Confira os números.")
      .transform((v) => (v ? formatCnpj(v) : ""))
      .default(""),
    company_address: z.string().trim().max(240).default(""),
    /** Encarregado pelo tratamento de dados pessoais (LGPD). */
    dpo_name: z.string().trim().max(120).default(""),
    /** Endereço público do site (https://...). Vazio = o endereço definido no servidor. */
    site_url: z
      .string()
      .trim()
      .max(200)
      .refine((v) => v === "" || /^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(v), "Use só o endereço, começando com https://")
      .default(""),
    support_email: z
      .string()
      .trim()
      .max(200)
      .refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "E-mail inválido")
      .default(""),
  }),
  /** Cor de destaque do site (botões, detalhes e ícones dourados). */
  appearance: z.object({
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use uma cor no formato #RRGGBB").default("#b9965b"),
  }),
  security: z.object({
    /** Modo manutenção: o workspace fica fechado para quem não é administrador. */
    maintenance: z.boolean().default(false),
    maintenance_message: z.string().trim().max(300).default(""),
    /** Novos cadastros. Quando fechado, contas criadas depois do fechamento não entram no workspace. */
    signup_open: z.boolean().default(true),
    signup_closed_at: z.string().nullable().default(null),
  }),
  legal: z.object({
    provider: z.enum(["", "oficial", "lic"]),
    contract: z.enum(["nc", "neg", "at"]),
    sources: z.object({
      legislation: z.boolean(),
      summaries: z.boolean(),
      case_law: z.boolean(),
      doctrine: z.boolean(),
      process_lookup: z.boolean(),
    }),
  }),
} as const;

export type SettingKey = keyof typeof settingsSchemas;
export type Settings = { [K in SettingKey]: z.infer<(typeof settingsSchemas)[K]> };
export const SETTING_KEYS = Object.keys(settingsSchemas) as SettingKey[];

const allFeatures = (on: FeatureKey[]) =>
  Object.fromEntries(FEATURE_KEYS.map((k) => [k, on.includes(k)])) as Record<FeatureKey, boolean>;

/** Mesmos valores semeados na migração. Usados quando a linha ainda não existe. */
export const DEFAULT_SETTINGS: Settings = {
  ai_model: { provider: "openai", model: "", base_url: "", research_provider: "", research_model: "", temperature: 0.2, max_output_tokens: null },
  ai_limits: { tokens_user_day: null, tokens_user_month: null, cost_month_brl: null, alert_pct: 80 },
  features: allFeatures(["assistant", "petitions", "documents"]),
  plan: {
    price_brl: 44.9,
    tokens_month: null,
    renewal: "auto",
    available: false,
    mp_plan_id: null,
    mp_plan_id_prod: null,
    features: allFeatures(["assistant", "petitions", "documents"]),
  },
  inter: { pix_key: "", agencia: "", conta: "" },
  billing: { provider: "mercadopago", enabled: false, environment: "test", environment_changed_at: null },
  trial: { days: 3, ai_requests: null, documents: null, petitions: null, max_tokens: null, on_expire: "block" },
  general: {
    site_name: DEFAULT_SITE_NAME,
    company_name: "",
    company_cnpj: "",
    company_address: "",
    dpo_name: "",
    site_url: "",
    support_email: "",
  },
  appearance: { accent: "#b9965b" },
  security: { maintenance: false, maintenance_message: "", signup_open: true, signup_closed_at: null },
  legal: {
    provider: "",
    contract: "nc",
    sources: { legislation: false, summaries: false, case_law: false, doctrine: false, process_lookup: false },
  },
};

/** Fornecedor da pesquisa em fontes oficiais: o escolhido; senão o principal, se ele pesquisar; senão OpenAI. */
export function researchProvider(config: Settings["ai_model"]): ResearchProvider {
  if (config.research_provider) return config.research_provider;
  return (RESEARCH_PROVIDERS as readonly string[]).includes(config.provider) ? (config.provider as ResearchProvider) : "openai";
}

/** Modelo da pesquisa em fontes oficiais: o escolhido; senão o modelo principal quando o fornecedor é o mesmo. */
export function researchModel(config: Settings["ai_model"]) {
  return config.research_model || (researchProvider(config) === config.provider ? config.model : "");
}

export function isSettingKey(key: string): key is SettingKey {
  return key in settingsSchemas;
}

export function parseSetting<K extends SettingKey>(key: K, value: unknown) {
  return settingsSchemas[key].safeParse(value) as z.ZodSafeParseResult<Settings[K]>;
}

/** Combina as linhas do banco com os padrões; linhas inválidas são ignoradas em favor do padrão. */
export function mergeSettings(rows: { key: string; value: unknown }[] | null | undefined): Settings {
  const out = structuredClone(DEFAULT_SETTINGS) as Record<SettingKey, unknown>;
  for (const row of rows ?? []) {
    if (!isSettingKey(row.key)) continue;
    const parsed = parseSetting(row.key, row.value);
    if (parsed.success) out[row.key] = parsed.data;
  }
  return out as Settings;
}

export type PublicSettings = {
  features: Settings["features"];
  plan: Pick<Settings["plan"], "price_brl" | "available" | "renewal">;
  trial: Settings["trial"];
};
