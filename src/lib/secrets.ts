import "server-only";
import { mpAccessToken as envMpToken, mpWebhookSecret as envMpWebhook, openAiKey as envOpenAiKey, aiEnvKey, secretStorageMissing, type MpEnvironment } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { AI_PROVIDER_INFO, type AiProvider } from "@/lib/settings";
import { decryptSecret, encryptSecret, parseMasterKey } from "@/lib/secret-crypto";

// Credenciais de integrações. Ordem de leitura: valor salvo no painel do Administrador Geral
// (cifrado em public.integration_secrets) e, se não houver, a variável de ambiente.
// Os valores nunca são devolvidos ao navegador: o painel só recebe "definida" e os 4 últimos caracteres.

export const AI_SECRET_NAMES = ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "AI_COMPATIBLE_API_KEY"] as const;
export const INTER_SECRET_NAMES = ["INTER_CLIENT_ID_TEST", "INTER_CLIENT_SECRET_TEST", "INTER_CLIENT_ID_PROD", "INTER_CLIENT_SECRET_PROD"] as const;
export const SECRET_NAMES = [...AI_SECRET_NAMES, "MP_ACCESS_TOKEN_TEST", "MP_ACCESS_TOKEN_PROD", "MP_WEBHOOK_SECRET", ...INTER_SECRET_NAMES] as const;
export type SecretName = (typeof SECRET_NAMES)[number];

export function isSecretName(v: string): v is SecretName {
  return (SECRET_NAMES as readonly string[]).includes(v);
}

export const SECRET_LIMITS = { min: 8, max: 600 };

function masterKey() {
  return parseMasterKey(process.env.APP_SECRETS_KEY);
}

/** O painel só consegue gravar se a chave mestra (APP_SECRETS_KEY, 32 bytes em base64) estiver no servidor. */
export function canStoreSecrets() {
  return masterKey() !== null && createAdminClient() !== null;
}

/** Itens que faltam no servidor para gravar pelo painel (só nomes, nunca valores). Vazio = pronto. */
export function storageProblems(): string[] {
  const problems = [...secretStorageMissing()];
  if (!process.env.APP_SECRETS_KEY) problems.push("APP_SECRETS_KEY (chave mestra de cifra)");
  else if (masterKey() === null) problems.push("APP_SECRETS_KEY está definida, mas não tem 32 bytes em base64");
  return problems;
}

const TTL_MS = 20_000;
const cache = new Map<SecretName, { value: string | null; at: number }>();

async function fromPanel(name: SecretName): Promise<string | null> {
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const key = masterKey();
  const admin = createAdminClient();
  let value: string | null = null;
  if (key && admin) {
    const { data } = await admin.from("integration_secrets").select("ciphertext").eq("name", name).maybeSingle();
    if (data?.ciphertext) value = decryptSecret(data.ciphertext, name, key);
  }
  cache.set(name, { value, at: Date.now() });
  return value;
}

export async function getOpenAiKey() {
  return (await fromPanel("OPENAI_API_KEY")) ?? envOpenAiKey();
}

/** Chave do fornecedor de IA escolhido no painel (painel primeiro, depois variável de ambiente). */
export async function getAiKey(provider: AiProvider): Promise<string | null> {
  const name = AI_PROVIDER_INFO[provider].secret as (typeof AI_SECRET_NAMES)[number];
  if (name === "OPENAI_API_KEY") return getOpenAiKey();
  return (await fromPanel(name)) ?? aiEnvKey(name);
}

export async function getMpAccessToken(env: MpEnvironment) {
  return (await fromPanel(env === "prod" ? "MP_ACCESS_TOKEN_PROD" : "MP_ACCESS_TOKEN_TEST")) ?? envMpToken(env);
}

/** Client ID e Client Secret da integração do Inter no ambiente pedido (só pelo painel). */
export async function getInterCredentials(env: MpEnvironment): Promise<{ clientId: string; clientSecret: string } | null> {
  const suffix = env === "prod" ? "PROD" : "TEST";
  const [clientId, clientSecret] = await Promise.all([fromPanel(`INTER_CLIENT_ID_${suffix}`), fromPanel(`INTER_CLIENT_SECRET_${suffix}`)]);
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export async function getMpWebhookSecret() {
  return (await fromPanel("MP_WEBHOOK_SECRET")) ?? envMpWebhook();
}

export type SecretStatus = { name: SecretName; source: "painel" | "ambiente" | null; last4: string | null };

/** Estado de cada credencial, sem expor valores. */
export async function secretStatuses(): Promise<Record<SecretName, SecretStatus>> {
  const admin = createAdminClient();
  const rows = admin ? (await admin.from("integration_secrets").select("name,last4")).data ?? [] : [];
  const stored = new Map(rows.map((r) => [r.name as string, r.last4 as string]));
  const envHas: Record<SecretName, boolean> = {
    OPENAI_API_KEY: !!envOpenAiKey(),
    ANTHROPIC_API_KEY: !!aiEnvKey("ANTHROPIC_API_KEY"),
    GEMINI_API_KEY: !!aiEnvKey("GEMINI_API_KEY"),
    OPENROUTER_API_KEY: !!aiEnvKey("OPENROUTER_API_KEY"),
    AI_COMPATIBLE_API_KEY: !!aiEnvKey("AI_COMPATIBLE_API_KEY"),
    MP_ACCESS_TOKEN_TEST: !!envMpToken("test"),
    MP_ACCESS_TOKEN_PROD: !!envMpToken("prod"),
    MP_WEBHOOK_SECRET: !!envMpWebhook(),
    INTER_CLIENT_ID_TEST: false,
    INTER_CLIENT_SECRET_TEST: false,
    INTER_CLIENT_ID_PROD: false,
    INTER_CLIENT_SECRET_PROD: false,
  };
  const out = {} as Record<SecretName, SecretStatus>;
  for (const name of SECRET_NAMES) {
    const last4 = stored.get(name) ?? null;
    out[name] = { name, source: last4 !== null ? "painel" : envHas[name] ? "ambiente" : null, last4 };
  }
  return out;
}

export async function saveSecret(name: SecretName, value: string, userId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const key = masterKey();
  const admin = createAdminClient();
  if (!key) return { ok: false, message: "APP_SECRETS_KEY não definida no servidor." };
  if (!admin) return { ok: false, message: "Supabase não configurado no servidor." };
  const { error } = await admin.from("integration_secrets").upsert({
    name,
    ciphertext: encryptSecret(value, name, key),
    last4: value.slice(-4),
    updated_at: new Date().toISOString(),
    updated_by: userId,
  });
  cache.delete(name);
  return error ? { ok: false, message: "Não foi possível gravar a credencial." } : { ok: true };
}

export async function removeSecret(name: SecretName): Promise<boolean> {
  const admin = createAdminClient();
  if (!admin) return false;
  const { error } = await admin.from("integration_secrets").delete().eq("name", name);
  cache.delete(name);
  return !error;
}
