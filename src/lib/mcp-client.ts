// Cliente mínimo de servidores MCP pela internet (transporte HTTP "streamable"), usado pela IA da JusLegis
// e pelo botão "Testar" do painel. Fala JSON-RPC 2.0: initialize, tools/list e tools/call.
// A resposta do servidor pode vir como JSON puro ou como eventos (text/event-stream); as duas são aceitas.

export type McpServer = { id: string; name: string; url: string; token: string | null };
export type McpTool = { name: string; description?: string; inputSchema?: Record<string, unknown> };

const PROTOCOL_VERSION = "2025-03-26";

export class McpError extends Error {}

/** Aceita só https (ou http em localhost) e sem usuário/senha no endereço. */
export function mcpUrl(raw: string): URL | null {
  try {
    const u = new URL(raw.trim());
    const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (u.username || u.password) return null;
    if (u.protocol !== "https:" && !(local && u.protocol === "http:")) return null;
    return u;
  } catch {
    return null;
  }
}

/** Nome seguro para enviar aos fornecedores de IA (letras, números, _ e -). */
export function mcpLabel(name: string, fallback = "servidor") {
  const s = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
  return s || fallback;
}

function parseBody(text: string, id: number): unknown {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const data = JSON.parse(trimmed);
    const list = Array.isArray(data) ? data : [data];
    return list.find((m) => m && m.id === id) ?? list[0];
  }
  // text/event-stream: procura a linha "data:" com a resposta deste pedido.
  let found: unknown = null;
  for (const block of trimmed.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .join("\n");
    if (!data) continue;
    try {
      const msg = JSON.parse(data);
      if (msg && msg.id === id) return msg;
      if (!found && msg && ("result" in msg || "error" in msg)) found = msg;
    } catch {
      /* evento que não é JSON */
    }
  }
  return found;
}

export class McpSession {
  private sessionId: string | null = null;
  private nextId = 1;
  constructor(private server: McpServer, private fetchImpl: typeof fetch = fetch, private timeoutMs = 20_000) {}

  private headers(): Record<string, string> {
    const h: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
    if (this.server.token) h.Authorization = /^(bearer|basic|token)\s/i.test(this.server.token) ? this.server.token : `Bearer ${this.server.token}`;
    if (this.sessionId) h["Mcp-Session-Id"] = this.sessionId;
    if (this.sessionId) h["MCP-Protocol-Version"] = PROTOCOL_VERSION;
    return h;
  }

  private async send(method: string, params?: unknown, notification = false): Promise<unknown> {
    const url = mcpUrl(this.server.url);
    if (!url) throw new McpError("Endereço inválido: use https://.");
    const id = this.nextId++;
    const body = notification ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id, method, params };
    let res: Response;
    try {
      res = await this.fetchImpl(url, { method: "POST", headers: this.headers(), body: JSON.stringify(body), signal: AbortSignal.timeout(this.timeoutMs) });
    } catch {
      throw new McpError("Não foi possível contatar o servidor.");
    }
    const sid = res.headers.get("mcp-session-id");
    if (sid) this.sessionId = sid;
    if (res.status === 401 || res.status === 403) throw new McpError(`Acesso recusado pelo servidor (HTTP ${res.status}). Confira a chave.`);
    if (!res.ok && !(notification && res.status === 202)) throw new McpError(`O servidor respondeu HTTP ${res.status}.`);
    if (notification) return null;
    const text = await res.text().catch(() => "");
    let msg: { result?: unknown; error?: { message?: string } } | null;
    try {
      msg = parseBody(text, id) as typeof msg;
    } catch {
      throw new McpError("Resposta do servidor em formato desconhecido.");
    }
    if (!msg) throw new McpError("O servidor não respondeu ao pedido.");
    if (msg.error) throw new McpError(`Erro do servidor: ${msg.error.message ?? "desconhecido"}.`);
    return msg.result;
  }

  async initialize() {
    const result = (await this.send("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "JusLegis", version: "1.0" },
    })) as { serverInfo?: { name?: string } } | null;
    await this.send("notifications/initialized", {}, true).catch(() => null);
    return result;
  }

  async listTools(): Promise<McpTool[]> {
    const result = (await this.send("tools/list", {})) as { tools?: McpTool[] } | null;
    return (result?.tools ?? []).filter((t) => t && typeof t.name === "string");
  }

  async callTool(name: string, args: unknown): Promise<string> {
    const result = (await this.send("tools/call", { name, arguments: args ?? {} })) as {
      content?: { type: string; text?: string }[];
      structuredContent?: unknown;
      isError?: boolean;
    } | null;
    const text = (result?.content ?? [])
      .map((c) => (c.type === "text" ? c.text ?? "" : `[conteúdo do tipo ${c.type}]`))
      .join("\n")
      .trim();
    const out = text || (result?.structuredContent ? JSON.stringify(result.structuredContent) : "");
    return (result?.isError ? "Erro da ferramenta: " : "") + (out || "(sem conteúdo)");
  }
}

/** Teste do painel: conecta e lista as ferramentas. */
export async function testMcpServer(server: McpServer, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; detail: string }> {
  try {
    const session = new McpSession(server, fetchImpl);
    const info = await session.initialize();
    const tools = await session.listTools();
    const names = tools.slice(0, 6).map((t) => t.name).join(", ");
    const who = info?.serverInfo?.name ? ` (${info.serverInfo.name})` : "";
    return { ok: true, detail: `Conectado${who}. ${tools.length} ferramenta(s)${names ? `: ${names}${tools.length > 6 ? "…" : ""}` : ""}.` };
  } catch (e) {
    return { ok: false, detail: e instanceof McpError ? e.message : "Falha inesperada ao conectar." };
  }
}
