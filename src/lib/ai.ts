import "server-only";
import { getAiKey } from "@/lib/secrets";
import { AI_PROVIDER_INFO, DEFAULT_SITE_NAME, type AiProvider, type Settings } from "@/lib/settings";
import { brandName } from "@/lib/site-config";
import { McpSession, mcpLabel, type McpServer } from "@/lib/mcp-client";

// Integração com os fornecedores de IA escolhidos no painel: OpenAI (Responses API), Anthropic (Messages API),
// Google Gemini (generateContent) e qualquer serviço compatível com a Chat Completions da OpenAI
// (OpenRouter, Groq, DeepSeek, Mistral, servidor próprio). A chave nunca sai do servidor.

export type AiInputPart =
  | { type: "input_text"; text: string }
  | { type: "input_file"; filename: string; file_data: string };

export type AiMessage =
  | { role: "user"; content: AiInputPart[] }
  | { role: "assistant"; content: string };

export type AiErrorCode = "not_configured" | "no_model" | "auth" | "model" | "quota" | "upstream" | "network";

export type AiResult =
  | { ok: true; text: string; model: string; inputTokens: number; outputTokens: number }
  | { ok: false; code: AiErrorCode; message: string; providerStatus?: number; providerMessage?: string };

export const defaultInstructions = (brand: string) =>
  `Você é o assistente jurídico do ${brand}, apoiando advogados brasileiros. Responda em português do Brasil, ` +
  "de forma objetiva e técnica. Nunca invente leis, súmulas, julgados ou números de processo: quando não tiver " +
  "certeza de uma fonte, diga isso claramente e indique que a referência precisa ser verificada. " +
  "Todo conteúdo é uma sugestão e deve ser revisado pelo advogado responsável.";

function errorMessages(provider: string): Record<AiErrorCode, string> {
  return {
    not_configured:
      "A API de IA ainda não está conectada. Nenhuma resposta foi gerada. A configuração é feita pelo administrador da plataforma.",
    no_model: "Nenhum modelo de IA foi autorizado pelo administrador. Nenhuma resposta foi gerada.",
    auth: `A credencial do fornecedor de IA (${provider}) foi recusada. Nenhuma resposta foi gerada.`,
    model: "O modelo configurado não está disponível para esta credencial. Nenhuma resposta foi gerada.",
    quota: `Limite de uso do fornecedor de IA (${provider}) atingido. Tente novamente mais tarde.`,
    upstream: `O fornecedor de IA (${provider}) retornou um erro. Nenhuma resposta foi gerada.`,
    network: `Não foi possível contatar o fornecedor de IA (${provider}). Nenhuma resposta foi gerada.`,
  };
}

export function aiError(code: AiErrorCode, provider: AiProvider = "openai"): AiResult {
  return { ok: false, code, message: errorMessages(AI_PROVIDER_INFO[provider].label)[code] };
}

type ResponsesApiOutput = {
  model?: string;
  output?: { type: string; content?: { type: string; text?: string }[] }[];
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { message?: string; code?: string } | null;
};

export function extractOutputText(data: ResponsesApiOutput) {
  return (data.output ?? [])
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content ?? [])
    .filter((c) => c.type === "output_text" && typeof c.text === "string")
    .map((c) => c.text)
    .join("\n")
    .trim();
}

type GenOpts = {
  config: Settings["ai_model"];
  instructions?: string;
  /** Nome do produto, para a instrução padrão e a identificação no OpenRouter. */
  brand?: string;
  input: AiMessage[];
  fetchImpl?: typeof fetch;
  /** Servidores MCP ativos no painel. A IA pode usar as ferramentas deles (exceto no Google Gemini). */
  mcp?: McpServer[];
};

/** Rótulos únicos para os servidores MCP (os fornecedores exigem nomes sem espaços nem acentos). */
export function mcpLabels(servers: McpServer[]) {
  const used = new Set<string>();
  return servers.map((s, i) => {
    let label = mcpLabel(s.name, `servidor_${i + 1}`);
    while (used.has(label)) label = `${label}_${i + 1}`;
    used.add(label);
    return label;
  });
}

const bareToken = (t: string) => t.replace(/^bearer\s+/i, "");

type ProviderCall = { url: string; headers: Record<string, string>; body: Record<string, unknown>; parse: (data: unknown) => { text: string; model?: string; inputTokens: number; outputTokens: number } };

const OPENROUTER_URL = "https://openrouter.ai/api/v1";

/** Endereço base da API compatível; aceita só https (ou http em localhost) e remove a barra final. */
export function compatibleBaseUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (u.protocol !== "https:" && !(local && u.protocol === "http:")) return null;
    return u.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function pdfBase64(fileData: string) {
  return fileData.replace(/^data:[^;]+;base64,/, "");
}

function openAiResponsesCall(key: string, o: GenOpts): ProviderCall {
  const body: Record<string, unknown> = {
    model: o.config.model,
    instructions: o.instructions || defaultInstructions(o.brand ?? DEFAULT_SITE_NAME),
    input: o.input,
    temperature: o.config.temperature,
    store: false,
  };
  if (o.config.max_output_tokens) body.max_output_tokens = o.config.max_output_tokens;
  const servers = o.mcp ?? [];
  if (servers.length) {
    const labels = mcpLabels(servers);
    body.tools = servers.map((s, i) => ({
      type: "mcp",
      server_label: labels[i],
      server_url: s.url,
      require_approval: "never",
      ...(s.token ? { headers: { Authorization: `Bearer ${bareToken(s.token)}` } } : {}),
    }));
  }
  return {
    url: "https://api.openai.com/v1/responses",
    headers: { Authorization: `Bearer ${key}` },
    body,
    parse: (raw) => {
      const data = raw as ResponsesApiOutput;
      return { text: extractOutputText(data), model: data.model, inputTokens: data.usage?.input_tokens ?? 0, outputTokens: data.usage?.output_tokens ?? 0 };
    },
  };
}

function chatCompletionsCall(key: string, baseUrl: string, o: GenOpts, extraHeaders: Record<string, string> = {}): ProviderCall {
  const messages: unknown[] = [{ role: "system", content: o.instructions || defaultInstructions(o.brand ?? DEFAULT_SITE_NAME) }];
  for (const m of o.input) {
    if (m.role === "assistant") messages.push({ role: "assistant", content: m.content });
    else
      messages.push({
        role: "user",
        content: m.content.map((p) =>
          p.type === "input_text" ? { type: "text", text: p.text } : { type: "file", file: { filename: p.filename, file_data: p.file_data } },
        ),
      });
  }
  const body: Record<string, unknown> = { model: o.config.model, messages, temperature: o.config.temperature };
  if (o.config.max_output_tokens) body.max_tokens = o.config.max_output_tokens;
  return {
    url: `${baseUrl}/chat/completions`,
    headers: { Authorization: `Bearer ${key}`, ...extraHeaders },
    body,
    parse: (raw) => {
      const data = raw as { model?: string; choices?: { message?: { content?: string | { type: string; text?: string }[] } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      const c = data.choices?.[0]?.message?.content;
      const text = typeof c === "string" ? c : (c ?? []).map((x) => x.text ?? "").join("\n");
      return { text: text.trim(), model: data.model, inputTokens: data.usage?.prompt_tokens ?? 0, outputTokens: data.usage?.completion_tokens ?? 0 };
    },
  };
}

function anthropicCall(key: string, o: GenOpts): ProviderCall {
  const messages = o.input.map((m) =>
    m.role === "assistant"
      ? { role: "assistant", content: m.content }
      : {
          role: "user",
          content: m.content.map((p) =>
            p.type === "input_text"
              ? { type: "text", text: p.text }
              : { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdfBase64(p.file_data) }, title: p.filename },
          ),
        },
  );
  const servers = o.mcp ?? [];
  const labels = mcpLabels(servers);
  const body: Record<string, unknown> = {
    model: o.config.model,
    system: o.instructions || defaultInstructions(o.brand ?? DEFAULT_SITE_NAME),
    messages,
    temperature: o.config.temperature,
    max_tokens: o.config.max_output_tokens ?? 4096,
  };
  const headers: Record<string, string> = { "x-api-key": key, "anthropic-version": "2023-06-01" };
  if (servers.length) {
    headers["anthropic-beta"] = "mcp-client-2025-04-04";
    body.mcp_servers = servers.map((s, i) => ({ type: "url", url: s.url, name: labels[i], ...(s.token ? { authorization_token: bareToken(s.token) } : {}) }));
  }
  return {
    url: "https://api.anthropic.com/v1/messages",
    headers,
    body,
    parse: (raw) => {
      const data = raw as { model?: string; content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
      const text = (data.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
      return { text: text.trim(), model: data.model, inputTokens: data.usage?.input_tokens ?? 0, outputTokens: data.usage?.output_tokens ?? 0 };
    },
  };
}

function geminiCall(key: string, o: GenOpts): ProviderCall {
  const contents = o.input.map((m) =>
    m.role === "assistant"
      ? { role: "model", parts: [{ text: m.content }] }
      : {
          role: "user",
          parts: m.content.map((p) =>
            p.type === "input_text" ? { text: p.text } : { inline_data: { mime_type: "application/pdf", data: pdfBase64(p.file_data) } },
          ),
        },
  );
  const generationConfig: Record<string, unknown> = { temperature: o.config.temperature };
  if (o.config.max_output_tokens) generationConfig.maxOutputTokens = o.config.max_output_tokens;
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(o.config.model)}:generateContent`,
    headers: { "x-goog-api-key": key },
    body: { systemInstruction: { parts: [{ text: o.instructions || defaultInstructions(o.brand ?? DEFAULT_SITE_NAME) }] }, contents, generationConfig },
    parse: (raw) => {
      const data = raw as { modelVersion?: string; candidates?: { content?: { parts?: { text?: string }[] } }[]; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } };
      const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("\n");
      return { text: text.trim(), model: data.modelVersion, inputTokens: data.usageMetadata?.promptTokenCount ?? 0, outputTokens: data.usageMetadata?.candidatesTokenCount ?? 0 };
    },
  };
}

function buildCall(key: string, o: GenOpts): ProviderCall | null {
  switch (o.config.provider) {
    case "openai":
      return openAiResponsesCall(key, o);
    case "anthropic":
      return anthropicCall(key, o);
    case "google":
      return geminiCall(key, o);
    case "openrouter":
      return chatCompletionsCall(key, OPENROUTER_URL, o, { "X-Title": o.brand ?? DEFAULT_SITE_NAME });
    case "compatible": {
      const base = compatibleBaseUrl(o.config.base_url);
      return base ? chatCompletionsCall(key, base, o) : null;
    }
  }
}

type Posted = { ok: true; data: unknown } | { ok: false; result: AiResult };

async function postCall(call: ProviderCall, provider: AiProvider, fetchImpl: typeof fetch): Promise<Posted> {
  let res: Response;
  try {
    res = await fetchImpl(call.url, {
      method: "POST",
      headers: { ...call.headers, "Content-Type": "application/json" },
      body: JSON.stringify(call.body),
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    return { ok: false, result: aiError("network", provider) };
  }
  const data = (await res.json().catch(() => ({}))) as { error?: { code?: string | number; status?: string; type?: string; message?: string } | null };
  if (!res.ok) {
    // Guarda o motivo dado pelo fornecedor (sem a chave) para o teste de conexão do painel explicar a falha.
    const withReason = (r: AiResult): Posted => ({
      ok: false,
      result: r.ok ? r : { ...r, providerStatus: res.status, providerMessage: typeof data.error?.message === "string" ? data.error.message.slice(0, 200) : undefined },
    });
    if (res.status === 401 || res.status === 403) return withReason(aiError("auth", provider));
    if (res.status === 404 || data.error?.code === "model_not_found" || data.error?.type === "not_found_error") return withReason(aiError("model", provider));
    // 402 = sem crédito no fornecedor (OpenRouter e outros); 429 = limite de uso.
    if (res.status === 402 || res.status === 429) return withReason(aiError("quota", provider));
    if (res.status === 400 && provider === "google" && data.error?.status === "INVALID_ARGUMENT" && /API key/i.test(JSON.stringify(data))) return withReason(aiError("auth", provider));
    return withReason(aiError("upstream", provider));
  }
  return { ok: true, data };
}

const MAX_TOOL_ROUNDS = 6;
const MAX_TOOL_OUTPUT = 20_000;

type ChatToolCall = { id: string; type?: string; function?: { name?: string; arguments?: string } };

/**
 * OpenRouter e serviços compatíveis não conectam servidores MCP sozinhos: a JusLegis lista as ferramentas,
 * entrega ao modelo como funções e executa cada chamada que o modelo pedir (até 6 rodadas).
 */
async function chatWithMcpTools(call: ProviderCall, o: GenOpts, provider: AiProvider, fetchImpl: typeof fetch): Promise<AiResult | null> {
  const servers = o.mcp ?? [];
  const labels = mcpLabels(servers);
  const tools: unknown[] = [];
  const route = new Map<string, { session: McpSession; tool: string }>();
  for (const [i, server] of servers.entries()) {
    try {
      const session = new McpSession(server, fetchImpl);
      await session.initialize();
      for (const t of await session.listTools()) {
        const fn = `${labels[i]}__${t.name}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
        if (route.has(fn)) continue;
        route.set(fn, { session, tool: t.name });
        tools.push({ type: "function", function: { name: fn, description: (t.description ?? "").slice(0, 1000), parameters: t.inputSchema ?? { type: "object", properties: {} } } });
      }
    } catch {
      /* servidor fora do ar: a IA segue sem as ferramentas dele */
    }
  }
  if (!tools.length) return null;

  const messages = [...((call.body.messages as unknown[]) ?? [])];
  let inputTokens = 0;
  let outputTokens = 0;
  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const lastRound = round === MAX_TOOL_ROUNDS;
    const body = { ...call.body, messages, ...(lastRound ? {} : { tools, tool_choice: "auto" }) };
    const posted = await postCall({ ...call, body }, provider, fetchImpl);
    if (!posted.ok) return posted.result;
    const data = posted.data as {
      model?: string;
      choices?: { message?: { content?: string | null; tool_calls?: ChatToolCall[] } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    inputTokens += data.usage?.prompt_tokens ?? 0;
    outputTokens += data.usage?.completion_tokens ?? 0;
    const message = data.choices?.[0]?.message;
    const calls = (message?.tool_calls ?? []).filter((c) => c?.id && c.function?.name);
    if (!calls.length || lastRound) {
      const text = (typeof message?.content === "string" ? message.content : "").trim();
      if (!text) return aiError("upstream", provider);
      return { ok: true, text, model: data.model ?? o.config.model, inputTokens, outputTokens };
    }
    messages.push({ role: "assistant", content: message?.content ?? null, tool_calls: calls });
    for (const c of calls) {
      const target = route.get(c.function!.name!);
      let output: string;
      if (!target) output = "Ferramenta desconhecida.";
      else {
        try {
          const args = c.function?.arguments ? JSON.parse(c.function.arguments) : {};
          output = await target.session.callTool(target.tool, args);
        } catch (e) {
          output = `Falha ao executar a ferramenta: ${e instanceof Error ? e.message : "erro desconhecido"}`;
        }
      }
      messages.push({ role: "tool", tool_call_id: c.id, content: output.slice(0, MAX_TOOL_OUTPUT) });
    }
  }
  return aiError("upstream", provider);
}

export async function generate(input: GenOpts): Promise<AiResult> {
  const opts: GenOpts = { ...input, brand: input.brand ?? (await brandName()) };
  const provider = opts.config.provider;
  const key = await getAiKey(provider);
  if (!key) return aiError("not_configured", provider);
  if (!opts.config.model) return aiError("no_model", provider);
  const call = buildCall(key, opts);
  if (!call) return aiError("not_configured", provider);
  const fetchImpl = opts.fetchImpl ?? fetch;

  if ((provider === "openrouter" || provider === "compatible") && opts.mcp?.length) {
    const withTools = await chatWithMcpTools(call, opts, provider, fetchImpl);
    if (withTools) return withTools;
  }

  const posted = await postCall(call, provider, fetchImpl);
  if (!posted.ok) return posted.result;
  const out = call.parse(posted.data);
  if (!out.text) return aiError("upstream", provider);
  return { ok: true, text: out.text, model: out.model ?? opts.config.model, inputTokens: out.inputTokens, outputTokens: out.outputTokens };
}
