import "server-only";
import { createHash } from "node:crypto";
import type { MpEnvironment } from "@/lib/env";
import { getInterCredentials } from "@/lib/secrets";
import {
  INTER_BASE,
  INTER_SCOPES,
  interCertBinding,
  type InterRec,
  type InterCobr,
  type InterResult,
} from "@/lib/inter-core";

// Banco Inter Empresas — Pix Automático (API Pix v2). A API exige certificado de cliente (mTLS): na Cloudflare,
// ele fica instalado no servidor como "mtls_certificates" (INTER_CERT para produção, INTER_CERT_SANDBOX para teste).
// Client ID e Client Secret vêm do painel, cifrados. Nenhuma cobrança é criada com as cobranças desligadas.

export * from "@/lib/inter-core";

type Fetcher = { fetch: typeof fetch };

/** Certificado do ambiente, se estiver instalado no servidor. */
export async function interFetcher(env: MpEnvironment): Promise<Fetcher | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const bindings = getCloudflareContext().env as unknown as Record<string, Fetcher | undefined>;
    const binding = bindings[interCertBinding(env)];
    return binding && typeof binding.fetch === "function" ? binding : null;
  } catch {
    return null;
  }
}

const tokens = new Map<string, { token: string; until: number }>();

async function getToken(env: MpEnvironment, fetcher: Fetcher): Promise<InterResult<string>> {
  const creds = await getInterCredentials(env);
  if (!creds) return { ok: false, status: 0, message: "Client ID e Client Secret do Inter não informados no painel." };
  const cacheKey = `${env}:${creds.clientId}`;
  const hit = tokens.get(cacheKey);
  if (hit && hit.until > Date.now()) return { ok: true, data: hit.token };
  try {
    const res = await fetcher.fetch(`${INTER_BASE[env]}/oauth/v2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        grant_type: "client_credentials",
        scope: INTER_SCOPES.join(" "),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; title?: string; detail?: string };
    if (!res.ok || !data.access_token) {
      return { ok: false, status: res.status, message: data.detail || data.title || `O Inter recusou o acesso (HTTP ${res.status}).` };
    }
    // O token vale 1 hora; guardamos por 50 minutos.
    tokens.set(cacheKey, { token: data.access_token, until: Date.now() + Math.min((data.expires_in ?? 3600) - 600, 3000) * 1000 });
    return { ok: true, data: data.access_token };
  } catch {
    return { ok: false, status: 0, message: "Não foi possível contatar o Inter." };
  }
}

export async function interRequest<T>(
  env: MpEnvironment,
  path: string,
  init: { method?: "GET" | "POST" | "PUT" | "PATCH"; body?: unknown } = {},
): Promise<InterResult<T>> {
  const fetcher = await interFetcher(env);
  if (!fetcher) {
    return { ok: false, status: 0, message: `O certificado do Inter (${env === "prod" ? "produção" : "teste"}) ainda não está instalado no servidor.` };
  }
  const token = await getToken(env, fetcher);
  if (!token.ok) return token;
  try {
    const res = await fetcher.fetch(INTER_BASE[env] + path, {
      method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${token.data}`, "Content-Type": "application/json" },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await res.json().catch(() => ({}))) as T & { title?: string; detail?: string; violacoes?: { razao?: string }[] };
    if (!res.ok) {
      const why = data?.violacoes?.[0]?.razao || data?.detail || data?.title;
      return { ok: false, status: res.status, message: why || `HTTP ${res.status}` };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, status: 0, message: "Não foi possível contatar o Inter." };
  }
}

/** Teste de conexão: pede um token e lista as recorrências do dia. Não cria nada. */
export async function testInterConnection(env: MpEnvironment): Promise<InterResult<string>> {
  const today = new Date().toISOString().slice(0, 10);
  const res = await interRequest<{ parametros?: unknown }>(env, `/pix/v2/rec?inicio=${today}T00:00:00Z&fim=${today}T23:59:59Z`);
  if (!res.ok) return res;
  return { ok: true, data: `Inter respondeu (${env === "prod" ? "produção" : "teste"}). Certificado e chaves aceitos.` };
}

/** txid estável (26 a 35 letras e números) para não criar a mesma cobrança duas vezes. */
export function stableTxid(...parts: string[]) {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);
}

/**
 * Jornada 3 do Pix Automático: o assinante paga o primeiro mês agora e, no mesmo QR Code, autoriza os próximos.
 * Passos da documentação do Inter: location da recorrência, cobrança imediata, recorrência ligada aos dois e
 * consulta da recorrência com o txid, que devolve o Pix Copia e Cola.
 */
export async function startInterSubscription(
  env: MpEnvironment,
  input: { userId: string; cpf: string; name: string; amount: number; pixKey: string; description: string; firstRecurringDate: string },
): Promise<InterResult<{ idRec: string; txid: string; pixCopiaECola: string }>> {
  const loc = await interRequest<{ id: number }>(env, "/pix/v2/locrec", { method: "POST" });
  if (!loc.ok) return loc;
  const txid = stableTxid("primeiro", input.userId, String(loc.data.id));
  const valor = input.amount.toFixed(2);
  const cob = await interRequest<{ txid: string }>(env, `/pix/v2/cob/${txid}`, {
    method: "PUT",
    body: {
      calendario: { expiracao: 3600 },
      devedor: { cpf: input.cpf, nome: input.name },
      valor: { original: valor },
      chave: input.pixKey,
      solicitacaoPagador: input.description.slice(0, 140),
    },
  });
  if (!cob.ok) return cob;
  const rec = await interRequest<InterRec>(env, "/pix/v2/rec", {
    method: "POST",
    body: {
      vinculo: { contrato: input.userId.replace(/-/g, "").slice(0, 35), devedor: { cpf: input.cpf, nome: input.name }, objeto: input.description.slice(0, 35) },
      calendario: { dataInicial: input.firstRecurringDate, periodicidade: "MENSAL" },
      valor: { valorRec: valor },
      politicaRetentativa: "PERMITE_3R_7D",
      loc: loc.data.id,
      ativacao: { dadosJornada: { txid } },
    },
  });
  if (!rec.ok) return rec;
  const qr = await interRequest<InterRec>(env, `/pix/v2/rec/${encodeURIComponent(rec.data.idRec)}?txid=${txid}`);
  if (!qr.ok) return qr;
  const pix = qr.data.dadosQR?.pixCopiaECola;
  if (!pix) return { ok: false, status: 0, message: "O Inter não devolveu o código Pix." };
  return { ok: true, data: { idRec: rec.data.idRec, txid, pixCopiaECola: pix } };
}

export async function getInterRec(env: MpEnvironment, idRec: string) {
  return interRequest<InterRec>(env, `/pix/v2/rec/${encodeURIComponent(idRec)}`);
}

export async function getInterCob(env: MpEnvironment, txid: string) {
  return interRequest<{ status: string; valor?: { original?: string } }>(env, `/pix/v2/cob/${encodeURIComponent(txid)}`);
}

export async function getInterCobr(env: MpEnvironment, txid: string) {
  return interRequest<InterCobr>(env, `/pix/v2/cobr/${encodeURIComponent(txid)}`);
}

/** Cria (ou confirma, se já existir) a cobrança do mês de uma recorrência aprovada. */
export async function putInterCobr(
  env: MpEnvironment,
  input: { idRec: string; dueDate: string; amount: number; info: string; agencia: string; conta: string },
): Promise<InterResult<InterCobr>> {
  const txid = stableTxid("mensal", input.idRec, input.dueDate);
  const res = await interRequest<InterCobr>(env, `/pix/v2/cobr/${txid}`, {
    method: "PUT",
    body: {
      idRec: input.idRec,
      infoAdicional: input.info.slice(0, 140),
      calendario: { dataDeVencimento: input.dueDate },
      valor: { original: input.amount.toFixed(2) },
      ajusteDiaUtil: true,
      recebedor: { agencia: input.agencia, conta: input.conta, tipoConta: "CORRENTE" },
    },
  });
  if (res.ok) return res;
  // Já existia: devolve a que está no Inter.
  const existing = await getInterCobr(env, txid);
  return existing.ok ? existing : res;
}

/** Cancela a recorrência no Inter (o assinante deixa de ser cobrado). */
export async function cancelInterRec(env: MpEnvironment, idRec: string) {
  return interRequest<InterRec>(env, `/pix/v2/rec/${encodeURIComponent(idRec)}`, { method: "PATCH", body: { status: "CANCELADA" } });
}

/** Cadastra no Inter o endereço que recebe os avisos de recorrências e de cobranças recorrentes. */
export async function registerInterWebhooks(env: MpEnvironment, url: string) {
  const a = await interRequest<unknown>(env, "/pix/v2/webhookrec", { method: "PUT", body: { webhookUrl: url } });
  if (!a.ok) return a;
  return interRequest<unknown>(env, "/pix/v2/webhookcobr", { method: "PUT", body: { webhookUrl: url } });
}

/** O que falta para o Inter cobrar no ambiente pedido. Lista vazia = pronto. */
export async function interMissing(
  env: MpEnvironment,
  settings: { pix_key: string; agencia: string; conta: string },
  lastCheck: { ok: boolean; at: string } | null,
  now = Date.now(),
): Promise<string[]> {
  const missing: string[] = [];
  if (!(await getInterCredentials(env))) missing.push("Client ID e Client Secret da integração");
  if (!settings.pix_key || !settings.agencia || !settings.conta) missing.push("Chave Pix, agência e conta");
  if (!(await interFetcher(env))) missing.push("Certificado instalado no servidor");
  const fresh = lastCheck?.ok && now - new Date(lastCheck.at).getTime() < 24 * 3600_000;
  if (!fresh) missing.push("Teste de conexão com sucesso nas últimas 24 horas");
  return missing;
}
