import { z } from "zod";

// Conexões cadastradas pelo Administrador Geral: APIs, servidores MCP e fontes jurídicas oficiais.
// Ficam numa única linha de public.admin_settings (chave "connections"), sem precisar de tabela nova.
// A chave de cada conexão é cifrada no servidor (AES-256-GCM, com o id da conexão como dado associado)
// e nunca volta ao navegador: o painel recebe só os 4 últimos caracteres.

export const CONNECTIONS_KEY = "connections";
export const CONNECTION_KINDS = ["api", "mcp", "legal"] as const;
export type ConnectionKind = (typeof CONNECTION_KINDS)[number];
export const LEGAL_CATEGORIES = ["legislation", "summaries", "case_law"] as const;
export type LegalCategory = (typeof LEGAL_CATEGORIES)[number];

export const LEGAL_CATEGORY_LABELS: Record<LegalCategory, string> = {
  legislation: "Legislação",
  summaries: "Súmulas",
  case_law: "Jurisprudência",
};

/** Sufixos de domínios públicos brasileiros aceitos como fonte jurídica oficial. */
export const OFFICIAL_SUFFIXES = [".gov.br", ".jus.br", ".leg.br", ".mp.br", ".def.br"];

const checkSchema = z.object({ ok: z.boolean(), detail: z.string(), at: z.string() }).nullable();

export const connectionSchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(CONNECTION_KINDS),
  name: z.string().trim().min(1).max(80),
  url: z.string().trim().min(1).max(400),
  category: z.enum(LEGAL_CATEGORIES).default("legislation"),
  header: z.string().trim().max(60).default("Authorization"),
  /** Texto antes da chave no cabeçalho (ex.: "Bearer " ou "APIKey "). */
  prefix: z.string().max(30).default("Bearer "),
  enabled: z.boolean().default(true),
  /** MCP: os assinantes também podem usar as ferramentas deste servidor na IA. Desligado, só o administrador usa. */
  for_subscribers: z.boolean().default(false),
  notes: z.string().trim().max(400).default(""),
  ciphertext: z.string().nullable().default(null),
  last4: z.string().max(4).nullable().default(null),
  last_check: checkSchema.default(null),
  updated_at: z.string().default(""),
});
export type Connection = z.infer<typeof connectionSchema>;
export type PublicConnection = Omit<Connection, "ciphertext"> & { hasSecret: boolean };

/** Lê a lista gravada; itens inválidos são ignorados. */
export function parseConnections(value: unknown): Connection[] {
  if (!Array.isArray(value)) return [];
  const out: Connection[] = [];
  for (const item of value) {
    const parsed = connectionSchema.safeParse(item);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

/** Conexões MCP ativas que valem para quem pergunta: o administrador vê todas; o assinante, só as liberadas. */
export function mcpServersFor(list: Connection[], admin: boolean): Connection[] {
  return list.filter((c) => c.kind === "mcp" && c.enabled && (admin || c.for_subscribers));
}

export function toPublic(c: Connection): PublicConnection {
  const { ciphertext, ...rest } = c;
  return { ...rest, hasSecret: !!ciphertext };
}

/** Domínio oficial a partir do que o administrador digitou ("tjgo.jus.br" ou um link completo). */
export function officialDomain(raw: string): string | null {
  const text = raw.trim().toLowerCase();
  if (!text) return null;
  let host: string;
  try {
    host = new URL(text.includes("://") ? text : `https://${text}`).hostname;
  } catch {
    return null;
  }
  host = host.replace(/^www\./, "");
  if (!/^[a-z0-9.-]+$/.test(host) || host.includes("..")) return null;
  return OFFICIAL_SUFFIXES.some((s) => host.endsWith(s)) ? host : null;
}

/** Endereço https de uma API ou servidor MCP. */
export function httpsUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" || u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Nome de cabeçalho HTTP válido para enviar a chave de uma API. */
export function validHeader(name: string) {
  return /^[A-Za-z0-9-]{1,60}$/.test(name);
}

/** Valida e normaliza o endereço conforme o tipo. Retorna a mensagem de erro, se houver. */
export function normalizeAddress(kind: ConnectionKind, url: string): { ok: true; url: string } | { ok: false; message: string } {
  if (kind === "legal") {
    const d = officialDomain(url);
    return d ? { ok: true, url: d } : { ok: false, message: `Use um domínio público oficial terminado em ${OFFICIAL_SUFFIXES.join(", ")} (ex.: tjgo.jus.br).` };
  }
  const u = httpsUrl(url);
  return u ? { ok: true, url: u } : { ok: false, message: "O endereço precisa começar com https://." };
}

/** Domínios extras de fontes jurídicas, por categoria, a partir das conexões ativas. */
export function legalDomainsFrom(list: Connection[]): Record<LegalCategory, string[]> {
  const out: Record<LegalCategory, string[]> = { legislation: [], summaries: [], case_law: [] };
  for (const c of list) {
    if (c.kind !== "legal" || !c.enabled) continue;
    const d = officialDomain(c.url);
    if (d && !out[c.category].includes(d)) out[c.category].push(d);
  }
  return out;
}

/** Modelos prontos para preencher o formulário com um clique. */
export type Preset = { name: string; url: string; category?: LegalCategory; header?: string; prefix?: string; notes?: string };
export const PRESETS: Record<ConnectionKind, Preset[]> = {
  mcp: [
    { name: "Mercado Pago MCP", url: "https://mcp.mercadopago.com/mcp", notes: "Chave: access token do Mercado Pago." },
  ],
  api: [
    { name: "DataJud (CNJ)", url: "https://api-publica.datajud.cnj.jus.br/api_publica_tjgo/_search", header: "Authorization", prefix: "APIKey ", notes: "Consulta pública de processos do CNJ. A chave pública fica na página da API Pública do DataJud." },
  ],
  legal: [
    { name: "Tribunal de Justiça de Goiás", url: "tjgo.jus.br", category: "case_law" },
    { name: "Conselho Nacional de Justiça", url: "cnj.jus.br", category: "case_law" },
    { name: "Diário Oficial da União", url: "in.gov.br", category: "legislation" },
    { name: "Assembleia Legislativa de Goiás", url: "al.go.leg.br", category: "legislation" },
  ],
};
