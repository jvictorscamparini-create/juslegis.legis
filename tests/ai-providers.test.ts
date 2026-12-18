import { afterEach, describe, expect, it, vi } from "vitest";
import { compatibleBaseUrl, generate } from "@/lib/ai";
import { testAi } from "@/lib/connection-tests";
import { DEFAULT_SETTINGS, mergeSettings, parseSetting, researchModel, type Settings } from "@/lib/settings";

const input = [
  { role: "user" as const, content: [{ type: "input_text" as const, text: "oi" }, { type: "input_file" as const, filename: "a.pdf", file_data: "data:application/pdf;base64,QUJD" }] },
  { role: "assistant" as const, content: "olá" },
];
const cfg = (provider: Settings["ai_model"]["provider"], extra: Partial<Settings["ai_model"]> = {}) => ({ ...DEFAULT_SETTINGS.ai_model, provider, model: "m-1", ...extra });

function capture(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

afterEach(() => vi.unstubAllEnvs());

describe("configuração do fornecedor", () => {
  it("linhas antigas (só OpenAI, sem campos novos) continuam válidas", () => {
    const s = mergeSettings([{ key: "ai_model", value: { provider: "openai", model: "x", temperature: 0.2, max_output_tokens: null } }]);
    expect(s.ai_model).toMatchObject({ provider: "openai", model: "x", base_url: "", research_model: "" });
  });
  it("aceita os novos fornecedores e recusa desconhecidos", () => {
    expect(parseSetting("ai_model", cfg("anthropic")).success).toBe(true);
    expect(parseSetting("ai_model", { ...cfg("openai"), provider: "inventado" }).success).toBe(false);
  });
  it("modelo da pesquisa oficial", () => {
    expect(researchModel(cfg("openai"))).toBe("m-1");
    // Anthropic também pesquisa: sem escolha própria, a pesquisa usa o mesmo fornecedor e modelo.
    expect(researchModel(cfg("anthropic"))).toBe("m-1");
    expect(researchModel(cfg("google"))).toBe("");
    expect(researchModel(cfg("anthropic", { research_model: "gpt-4o-mini" }))).toBe("gpt-4o-mini");
  });
  it("endereço compatível só https (ou localhost)", () => {
    expect(compatibleBaseUrl("https://api.deepseek.com/v1/")).toBe("https://api.deepseek.com/v1");
    expect(compatibleBaseUrl("http://exemplo.com/v1")).toBeNull();
    expect(compatibleBaseUrl("http://localhost:11434/v1")).toBe("http://localhost:11434/v1");
    expect(compatibleBaseUrl("lixo")).toBeNull();
  });
});

describe("generate com vários fornecedores", () => {
  it("Anthropic: cabeçalhos, PDF como documento e leitura da resposta", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "ka");
    const { f, calls } = capture(200, { model: "m-1", content: [{ type: "text", text: "Oi" }], usage: { input_tokens: 3, output_tokens: 4 } });
    const r = await generate({ config: cfg("anthropic"), input, fetchImpl: f });
    expect(r).toEqual({ ok: true, text: "Oi", model: "m-1", inputTokens: 3, outputTokens: 4 });
    expect(calls[0].url).toBe("https://api.anthropic.com/v1/messages");
    const h = calls[0].init.headers as Record<string, string>;
    expect(h["x-api-key"]).toBe("ka");
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.max_tokens).toBe(4096);
    expect(body.messages[0].content[1]).toMatchObject({ type: "document", source: { data: "QUJD", media_type: "application/pdf" } });
  });
  it("Google Gemini: modelo no endereço e papel model", async () => {
    vi.stubEnv("GEMINI_API_KEY", "kg");
    const { f, calls } = capture(200, { candidates: [{ content: { parts: [{ text: "Oi" }] } }], usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 1 } });
    const r = await generate({ config: cfg("google"), input, fetchImpl: f });
    expect(r).toMatchObject({ ok: true, text: "Oi", inputTokens: 2, outputTokens: 1 });
    expect(calls[0].url).toContain("/models/m-1:generateContent");
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.contents[1].role).toBe("model");
    expect(body.contents[0].parts[1]).toEqual({ inline_data: { mime_type: "application/pdf", data: "QUJD" } });
  });
  it("OpenRouter e compatível usam Chat Completions", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "ko");
    vi.stubEnv("AI_COMPATIBLE_API_KEY", "kc");
    const ok = { model: "m-1", choices: [{ message: { content: "Oi" } }], usage: { prompt_tokens: 1, completion_tokens: 2 } };
    const a = capture(200, ok);
    expect(await generate({ config: cfg("openrouter"), input, fetchImpl: a.f })).toMatchObject({ ok: true, text: "Oi", outputTokens: 2 });
    expect(a.calls[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    const b = capture(200, ok);
    expect(await generate({ config: cfg("compatible", { base_url: "https://api.deepseek.com/v1" }), input, fetchImpl: b.f })).toMatchObject({ ok: true });
    expect(b.calls[0].url).toBe("https://api.deepseek.com/v1/chat/completions");
    expect(JSON.parse(String(b.calls[0].init.body)).messages[0].role).toBe("system");
  });
  it("sem chave do fornecedor escolhido não chama a rede, mesmo com chave da OpenAI", async () => {
    vi.stubEnv("OPENAI_API_KEY", "k");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const f = vi.fn();
    const r = await generate({ config: cfg("anthropic"), input, fetchImpl: f as unknown as typeof fetch });
    expect(r).toMatchObject({ ok: false, code: "not_configured" });
    expect(f).not.toHaveBeenCalled();
  });
  it("compatível sem endereço válido não chama a rede", async () => {
    vi.stubEnv("AI_COMPATIBLE_API_KEY", "kc");
    const f = vi.fn();
    expect(await generate({ config: cfg("compatible", { base_url: "http://x.com" }), input, fetchImpl: f as unknown as typeof fetch })).toMatchObject({ ok: false });
    expect(f).not.toHaveBeenCalled();
  });
  it("mapeia erros e cita o fornecedor", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "ka");
    const r = await generate({ config: cfg("anthropic"), input, fetchImpl: capture(401, {}).f });
    expect(r).toMatchObject({ ok: false, code: "auth" });
    expect(!r.ok && r.message).toContain("Anthropic");
  });
});

describe("testAi (nunca simula sucesso)", () => {
  it("falta chave ou modelo", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    expect((await testAi(cfg("google"))).ok).toBe(false);
    vi.stubEnv("GEMINI_API_KEY", "kg");
    expect((await testAi(cfg("google", { model: "" }))).ok).toBe(false);
  });
  it("sucesso só quando o fornecedor responde", async () => {
    vi.stubEnv("GEMINI_API_KEY", "kg");
    const r = await testAi(cfg("google"), capture(200, { candidates: [{ content: { parts: [{ text: "OK" }] } }] }).f);
    expect(r.ok).toBe(true);
    expect(r.detail).toContain("Gemini");
  });
});
