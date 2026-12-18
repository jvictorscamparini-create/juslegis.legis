import { afterEach, describe, expect, it, vi } from "vitest";
import { generate } from "@/lib/ai";
import { legalDomainsFrom, normalizeAddress, officialDomain, parseConnections } from "@/lib/connections";
import { McpSession, mcpUrl, testMcpServer } from "@/lib/mcp-client";
import { searchOfficialLegalSources } from "@/lib/legal-research";
import { DEFAULT_SETTINGS, mergeSettings, researchModel, researchProvider, type Settings } from "@/lib/settings";

afterEach(() => vi.unstubAllEnvs());

const cfg = (provider: Settings["ai_model"]["provider"], extra: Partial<Settings["ai_model"]> = {}) => ({ ...DEFAULT_SETTINGS.ai_model, provider, model: "m-1", ...extra });
const server = { id: "s1", name: "Mercado Pago MCP", url: "https://mcp.exemplo.com/mcp", token: "tok-123" };

/** Servidor MCP falso: responde initialize, tools/list e tools/call (em JSON ou em eventos). */
function fakeMcp(opts: { sse?: boolean; onCall?: (name: string, args: unknown) => string } = {}) {
  return async (init: RequestInit) => {
    const msg = JSON.parse(String(init.body));
    const headers: Record<string, string> = { "mcp-session-id": "sess-1", "Content-Type": opts.sse ? "text/event-stream" : "application/json" };
    if (!("id" in msg)) return new Response(null, { status: 202, headers });
    let result: unknown = {};
    if (msg.method === "initialize") result = { serverInfo: { name: "falso" }, capabilities: { tools: {} } };
    if (msg.method === "tools/list") result = { tools: [{ name: "buscar_pagamento", description: "Busca um pagamento", inputSchema: { type: "object", properties: { id: { type: "string" } } } }] };
    if (msg.method === "tools/call") result = { content: [{ type: "text", text: opts.onCall?.(msg.params.name, msg.params.arguments) ?? "ok" }] };
    const body = JSON.stringify({ jsonrpc: "2.0", id: msg.id, result });
    return new Response(opts.sse ? `event: message\ndata: ${body}\n\n` : body, { status: 200, headers });
  };
}

describe("cadastro de conexões", () => {
  it("domínio oficial: aceita só domínios públicos brasileiros", () => {
    expect(officialDomain("https://www.tjgo.jus.br/index.php")).toBe("tjgo.jus.br");
    expect(officialDomain("in.gov.br")).toBe("in.gov.br");
    expect(officialDomain("jusbrasil.com.br")).toBeNull();
    expect(officialDomain("tjgo.jus.br.exemplo.com")).toBeNull();
  });
  it("API e MCP precisam de https", () => {
    expect(normalizeAddress("mcp", "http://x.com/mcp")).toMatchObject({ ok: false });
    expect(normalizeAddress("api", "https://api.x.com/v1")).toEqual({ ok: true, url: "https://api.x.com/v1" });
    expect(mcpUrl("https://u:p@x.com")).toBeNull();
  });
  it("lista gravada: ignora itens inválidos e soma só fontes ativas", () => {
    const list = parseConnections([
      { id: "a", kind: "legal", name: "TJGO", url: "tjgo.jus.br", category: "case_law" },
      { id: "b", kind: "legal", name: "Off", url: "tjsp.jus.br", category: "case_law", enabled: false },
      { id: "c", kind: "nada", name: "x", url: "y" },
    ]);
    expect(list).toHaveLength(2);
    expect(legalDomainsFrom(list)).toEqual({ legislation: [], summaries: [], case_law: ["tjgo.jus.br"] });
  });
  it("cobranças e pesquisa: padrões e linhas antigas continuam válidos", () => {
    const s = mergeSettings([{ key: "ai_model", value: { provider: "openrouter", model: "x", temperature: 0.2, max_output_tokens: null } }]);
    expect(s.billing.enabled).toBe(false);
    expect(researchProvider(s.ai_model)).toBe("openrouter");
    expect(researchProvider(cfg("google"))).toBe("openai");
    expect(researchModel(cfg("google", { research_provider: "openrouter", research_model: "openai/gpt-4o-mini" }))).toBe("openai/gpt-4o-mini");
  });
});

describe("cliente MCP", () => {
  it("conecta, guarda a sessão e lista ferramentas (JSON e eventos)", async () => {
    for (const sse of [false, true]) {
      const seen: Record<string, string>[] = [];
      const mcp = fakeMcp({ sse });
      const f = (async (_u: URL, init: RequestInit) => {
        seen.push(init.headers as Record<string, string>);
        return mcp(init);
      }) as unknown as typeof fetch;
      const r = await testMcpServer(server, f);
      expect(r.ok).toBe(true);
      expect(r.detail).toContain("buscar_pagamento");
      expect(seen[0].Authorization).toBe("Bearer tok-123");
      expect(seen.at(-1)?.["Mcp-Session-Id"]).toBe("sess-1");
    }
  });
  it("chave recusada vira mensagem clara", async () => {
    const f = (async () => new Response("", { status: 401 })) as unknown as typeof fetch;
    expect(await testMcpServer(server, f)).toEqual({ ok: false, detail: "Acesso recusado pelo servidor (HTTP 401). Confira a chave." });
  });
  it("executa uma ferramenta", async () => {
    const mcp = fakeMcp({ onCall: (n, a) => `${n}:${JSON.stringify(a)}` });
    const s = new McpSession(server, ((_u: URL, i: RequestInit) => mcp(i)) as unknown as typeof fetch);
    await s.initialize();
    expect(await s.callTool("buscar_pagamento", { id: "9" })).toBe('buscar_pagamento:{"id":"9"}');
  });
});

describe("IA com servidores MCP", () => {
  it("OpenRouter: entrega as ferramentas ao modelo e executa a chamada pedida", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "or-key");
    const mcp = fakeMcp({ onCall: () => "pagamento aprovado" });
    const aiBodies: Record<string, unknown>[] = [];
    const f = (async (url: string | URL, init: RequestInit) => {
      if (String(url).startsWith("https://mcp.exemplo.com")) return mcp(init);
      const body = JSON.parse(String(init.body));
      aiBodies.push(body);
      const reply = aiBodies.length === 1
        ? { choices: [{ message: { content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "Mercado_Pago_MCP__buscar_pagamento", arguments: '{"id":"9"}' } }] } }], usage: { prompt_tokens: 5, completion_tokens: 2 } }
        : { model: "openai/gpt-4o-mini", choices: [{ message: { content: "O pagamento foi aprovado." } }], usage: { prompt_tokens: 7, completion_tokens: 3 } };
      return new Response(JSON.stringify(reply), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await generate({ config: cfg("openrouter"), input: [{ role: "user", content: [{ type: "input_text", text: "status do pagamento 9?" }] }], mcp: [server], fetchImpl: f });
    expect(r).toMatchObject({ ok: true, text: "O pagamento foi aprovado.", inputTokens: 12, outputTokens: 5 });
    expect((aiBodies[0].tools as { function: { name: string } }[])[0].function.name).toBe("Mercado_Pago_MCP__buscar_pagamento");
    const toolMsg = (aiBodies[1].messages as { role: string; content: string }[]).find((m) => m.role === "tool");
    expect(toolMsg?.content).toBe("pagamento aprovado");
  });
  it("OpenAI e Anthropic recebem os servidores no formato nativo", async () => {
    vi.stubEnv("OPENAI_API_KEY", "k");
    vi.stubEnv("ANTHROPIC_API_KEY", "k");
    const bodies: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
    const f = (async (url: string, init: RequestInit) => {
      bodies.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(url.includes("openai")
        ? { output: [{ type: "message", content: [{ type: "output_text", text: "ok" }] }] }
        : { content: [{ type: "text", text: "ok" }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const input = [{ role: "user" as const, content: [{ type: "input_text" as const, text: "oi" }] }];
    await generate({ config: cfg("openai"), input, mcp: [server], fetchImpl: f });
    await generate({ config: cfg("anthropic"), input, mcp: [server], fetchImpl: f });
    expect(bodies[0].body.tools).toEqual([{ type: "mcp", server_label: "Mercado_Pago_MCP", server_url: server.url, require_approval: "never", headers: { Authorization: "Bearer tok-123" } }]);
    expect(bodies[1].headers["anthropic-beta"]).toBe("mcp-client-2025-04-04");
    expect(bodies[1].body.mcp_servers).toEqual([{ type: "url", url: server.url, name: "Mercado_Pago_MCP", authorization_token: "tok-123" }]);
  });
});

describe("pesquisa em fontes oficiais com outros fornecedores", () => {
  const sourceUrl = "https://www.tjgo.jus.br/jurisprudencia/acordao-1";
  it("OpenRouter: filtra os domínios e aceita sites cadastrados no painel", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "or-key");
    const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "https://openrouter.ai/api/v1/chat/completions") {
        const body = JSON.parse(String(init?.body));
        expect(body.plugins[0].include_domains).toContain("tjgo.jus.br");
        return new Response(JSON.stringify({ model: "x", choices: [{ message: { content: "ok", annotations: [{ type: "url_citation", url_citation: { url: sourceUrl, title: "Acórdão" } }, { type: "url_citation", url_citation: { url: "https://blog.exemplo.com/a", title: "Blog" } }] } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }), { status: 200 });
      }
      return new Response("", { status: 200 });
    }) as unknown as typeof fetch;
    const r = await searchOfficialLegalSources({ provider: "openrouter", extraDomains: { case_law: ["tjgo.jus.br"] }, model: "x", topic: "dano moral", petitionType: "", area: "", categories: ["case_law"], fetchImpl: f });
    expect(r).toMatchObject({ ok: true, sources: [{ url: sourceUrl, category: "case_law" }], inputTokens: 3 });
  });
  it("Anthropic: usa a busca com domínios permitidos", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "a-key");
    const url = "https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm";
    const f = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "https://api.anthropic.com/v1/messages") {
        const body = JSON.parse(String(init?.body));
        expect(body.tools[0].allowed_domains).toContain("planalto.gov.br");
        return new Response(JSON.stringify({ content: [{ type: "web_search_tool_result", content: [{ type: "web_search_result", url, title: "CDC" }] }, { type: "text", text: "ok" }], usage: { input_tokens: 4, output_tokens: 2 } }), { status: 200 });
      }
      return new Response("", { status: 200 });
    }) as unknown as typeof fetch;
    const r = await searchOfficialLegalSources({ provider: "anthropic", model: "claude", topic: "CDC", petitionType: "", area: "", categories: ["legislation"], fetchImpl: f });
    expect(r).toMatchObject({ ok: true, sources: [{ url, title: "CDC", category: "legislation" }] });
  });
});
