import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptSecret, encryptSecret, parseMasterKey } from "@/lib/secret-crypto";
import { CONNECTIONS_KEY, legalDomainsFrom, mcpServersFor, normalizeAddress, parseConnections, validHeader, type Connection, type ConnectionKind, type LegalCategory } from "@/lib/connections";
import type { McpServer } from "@/lib/mcp-client";

// Leitura e gravação das conexões do painel. Só o servidor (service role) grava; o texto cifrado
// nunca é registrado no log nem devolvido ao navegador.

const aad = (id: string) => `conn:${id}`;
const masterKey = () => parseMasterKey(process.env.APP_SECRETS_KEY);

const TTL_MS = 20_000;
let cache: { list: Connection[]; at: number } | null = null;

export async function loadConnections(fresh = false): Promise<Connection[]> {
  if (!fresh && cache && Date.now() - cache.at < TTL_MS) return cache.list;
  const admin = createAdminClient();
  if (!admin) return [];
  const { data } = await admin.from("admin_settings").select("value").eq("key", CONNECTIONS_KEY).maybeSingle();
  const list = parseConnections(data?.value);
  cache = { list, at: Date.now() };
  return list;
}

async function writeConnections(list: Connection[], userId: string | null) {
  const admin = createAdminClient();
  if (!admin) return false;
  const { error } = await admin
    .from("admin_settings")
    .upsert({ key: CONNECTIONS_KEY, value: list, updated_at: new Date().toISOString(), updated_by: userId });
  cache = null;
  return !error;
}

export function connectionSecret(c: Connection): string | null {
  const key = masterKey();
  if (!c.ciphertext || !key) return null;
  return decryptSecret(c.ciphertext, aad(c.id), key);
}

export type ConnectionInput = {
  id?: string;
  kind: ConnectionKind;
  name: string;
  url: string;
  category?: LegalCategory;
  header?: string;
  prefix?: string;
  enabled?: boolean;
  for_subscribers?: boolean;
  notes?: string;
  /** Nova chave; vazio ou ausente mantém a atual. */
  secret?: string;
  removeSecret?: boolean;
};

export async function saveConnection(input: ConnectionInput, userId: string): Promise<{ ok: true; connection: Connection } | { ok: false; message: string }> {
  const addr = normalizeAddress(input.kind, input.url);
  if (!addr.ok) return addr;
  const list = await loadConnections(true);
  const existing = input.id ? list.find((c) => c.id === input.id) : undefined;
  if (input.id && !existing) return { ok: false, message: "Conexão não encontrada." };
  const header = (input.header ?? existing?.header ?? "Authorization").trim() || "Authorization";
  if (input.kind === "api" && !validHeader(header)) return { ok: false, message: "Nome do cabeçalho inválido (use letras, números e hífen)." };
  const id = existing?.id ?? randomUUID();

  let ciphertext = existing?.ciphertext ?? null;
  let last4 = existing?.last4 ?? null;
  const secret = input.secret?.trim();
  if (input.removeSecret) {
    ciphertext = null;
    last4 = null;
  } else if (secret) {
    const key = masterKey();
    if (!key) return { ok: false, message: "Falta a chave mestra de cifra (APP_SECRETS_KEY) no servidor para guardar chaves." };
    ciphertext = encryptSecret(secret, aad(id), key);
    last4 = secret.slice(-4);
  }
  const addressChanged = !existing || existing.url !== addr.url || existing.kind !== input.kind;

  const connection: Connection = {
    id,
    kind: input.kind,
    name: input.name.trim(),
    url: addr.url,
    category: input.category ?? existing?.category ?? "legislation",
    header,
    prefix: (input.prefix ?? existing?.prefix ?? (header.toLowerCase() === "authorization" ? "Bearer " : "")).slice(0, 30),
    enabled: input.enabled ?? existing?.enabled ?? true,
    for_subscribers: input.for_subscribers ?? existing?.for_subscribers ?? false,
    notes: (input.notes ?? existing?.notes ?? "").trim(),
    ciphertext,
    last4,
    last_check: addressChanged || secret || input.removeSecret ? null : existing?.last_check ?? null,
    updated_at: new Date().toISOString(),
  };
  const next = existing ? list.map((c) => (c.id === id ? connection : c)) : [...list, connection];
  if (!(await writeConnections(next, userId))) return { ok: false, message: "Não foi possível gravar a conexão." };
  return { ok: true, connection };
}

export async function deleteConnection(id: string, userId: string): Promise<Connection | null> {
  const list = await loadConnections(true);
  const found = list.find((c) => c.id === id);
  if (!found) return null;
  return (await writeConnections(list.filter((c) => c.id !== id), userId)) ? found : null;
}

export async function recordConnectionCheck(id: string, check: { ok: boolean; detail: string }, userId: string) {
  const list = await loadConnections(true);
  const next = list.map((c) => (c.id === id ? { ...c, last_check: { ...check, at: new Date().toISOString() } } : c));
  await writeConnections(next, userId);
}

/** Servidores MCP ativos, com a chave decifrada (só para uso no servidor). */
/**
 * Servidores MCP que a IA pode usar nesta conversa. O administrador usa todos os ativos; os assinantes só os
 * liberados para eles, porque a chave de cada servidor é a do dono do JusCerta (ex.: a conta do Mercado Pago).
 */
export async function enabledMcpServers(opts: { admin: boolean }): Promise<McpServer[]> {
  try {
    const list = await loadConnections();
    return mcpServersFor(list, opts.admin)
      .map((c) => ({ id: c.id, name: c.name, url: c.url, token: connectionSecret(c) }));
  } catch {
    return [];
  }
}

/** Domínios de fontes jurídicas cadastrados no painel (ativos). */
export async function extraLegalDomains(): Promise<Record<LegalCategory, string[]>> {
  try {
    return legalDomainsFrom(await loadConnections());
  } catch {
    return { legislation: [], summaries: [], case_law: [] };
  }
}
