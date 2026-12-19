// Leitura centralizada das variáveis de ambiente. Segredos só são acessados no servidor.

export function supabasePublicConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && anonKey ? { url, anonKey } : null;
}

export function isSupabaseConfigured() {
  return supabasePublicConfig() !== null;
}

/**
 * Chave de serviço do Supabase (só servidor). Aceita o nome clássico e o da integração Supabase da Vercel
 * (SUPABASE_SECRET_KEY), que cumpre a mesma função e já vem configurada em Produção.
 */
export function serviceRoleKey() {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || null;
}

/** O que falta no servidor para o painel gravar credenciais (só nomes, nunca valores). */
export function secretStorageMissing(): string[] {
  const missing: string[] = [];
  if (!supabasePublicConfig()) missing.push("NEXT_PUBLIC_SUPABASE_URL / chave pública");
  if (!serviceRoleKey()) missing.push("SUPABASE_SERVICE_ROLE_KEY (ou SUPABASE_SECRET_KEY)");
  return missing;
}

export function openAiKey() {
  return process.env.OPENAI_API_KEY || null;
}

/** Chaves dos outros fornecedores de IA (alternativa ao painel). */
export function aiEnvKey(name: "ANTHROPIC_API_KEY" | "GEMINI_API_KEY" | "OPENROUTER_API_KEY" | "AI_COMPATIBLE_API_KEY") {
  if (name === "GEMINI_API_KEY") return process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || null;
  return process.env[name] || null;
}

export type MpEnvironment = "test" | "prod";

/** Ambiente definido no servidor (variável MERCADO_PAGO_ENVIRONMENT). Use activeMpEnvironment() no código. */
export function mpEnvironment(): MpEnvironment {
  return (process.env.MERCADO_PAGO_ENVIRONMENT ?? process.env.MP_ENVIRONMENT) === "prod" ? "prod" : "test";
}

/**
 * Ambiente em uso: o escolhido no painel (Mercado Pago > Ambiente). A variável do servidor só consegue
 * forçar produção; com ela em "test", quem decide é o painel.
 */
export function resolveMpEnvironment(panel: MpEnvironment | undefined | null): MpEnvironment {
  return panel === "prod" || mpEnvironment() === "prod" ? "prod" : "test";
}

export function mpAccessToken(env: MpEnvironment = mpEnvironment()) {
  const token = env === "prod" ? process.env.MP_ACCESS_TOKEN_PROD : process.env.MERCADO_PAGO_ACCESS_TOKEN || process.env.MP_ACCESS_TOKEN_TEST;
  return token || null;
}

export function mpWebhookSecret() {
  return process.env.MERCADO_PAGO_WEBHOOK_SECRET || process.env.MP_WEBHOOK_SECRET || null;
}

/**
 * Trava de cobranças. Libera a criação de checkouts quando o Administrador Geral liga "Cobranças" no painel
 * (Mercado Pago > Ambiente) ou quando a variável BILLING_ENABLED vale exatamente "true".
 */
export function isBillingEnabled(panelEnabled = false) {
  return panelEnabled === true || process.env.BILLING_ENABLED === "true";
}

export function siteUrl() {
  // Nas prévias da Vercel NEXT_PUBLIC_SITE_URL não existe; VERCEL_URL aponta para o próprio deployment.
  const vercel = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null;
  return (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || vercel || "http://localhost:3000").replace(/\/$/, "");
}

/** Modelo OpenAI padrão (fallback; o Admin Geral pode sobrescrever no banco). */
export function openAiModelDefault() {
  return process.env.OPENAI_MODEL || null;
}

/** DataJud/CNJ: a consulta só existe se ambas as variáveis estiverem definidas. */
export function datajudConfig() {
  const url = process.env.DATAJUD_API_URL;
  const key = process.env.DATAJUD_API_KEY;
  return url && key ? { url, key } : null;
}
