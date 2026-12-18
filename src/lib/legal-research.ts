import "server-only";

import { createHash } from "node:crypto";
import { getAiKey } from "@/lib/secrets";
import type { ResearchProvider } from "@/lib/settings";

export type LegalSourceCategory = "legislation" | "summaries" | "case_law";

export type VerifiedLegalSource = {
  title: string;
  url: string;
  category: "legislation" | "case_law";
  verified_at: string;
};

export type VerifiedLegalResearch = {
  topic: string;
  categories: LegalSourceCategory[];
  request_hash: string;
  consulted_at: string;
  sources: VerifiedLegalSource[];
};

type ResearchResponse = {
  model?: string;
  output?: {
    type?: string;
    content?: {
      annotations?: {
        type?: string;
        url?: string;
        title?: string;
        url_citation?: { url?: string; title?: string };
      }[];
    }[];
    action?: { sources?: { url?: string; title?: string }[] };
  }[];
  usage?: { input_tokens?: number; output_tokens?: number };
};

export const OFFICIAL_DOMAINS: Record<LegalSourceCategory, string[]> = {
  legislation: ["planalto.gov.br", "lexml.gov.br", "senado.leg.br", "camara.leg.br"],
  summaries: ["stf.jus.br", "stj.jus.br"],
  case_law: ["stf.jus.br", "stj.jus.br", "tst.jus.br", "tse.jus.br", "trf.jus.br", "trt.jus.br", "tre.jus.br"],
};

export type LegalResearchResult =
  | { ok: true; model: string; sources: VerifiedLegalSource[]; inputTokens: number; outputTokens: number }
  | { ok: false; code: "not_configured" | "no_model" | "upstream" | "network" | "no_sources" };

export function legalResearchHash(input: {
  topic: string;
  petitionType: string;
  area: string;
  categories: LegalSourceCategory[];
  foundations: string[];
}) {
  const normalized = {
    topic: input.topic.trim(),
    petitionType: input.petitionType.trim(),
    area: input.area.trim(),
    categories: [...input.categories].sort(),
    foundations: input.foundations.map((foundation) => foundation.trim()).filter(Boolean).sort(),
  };
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

type DomainMap = Record<LegalSourceCategory, string[]>;

/** Domínios fixos somados aos cadastrados no painel (Fontes jurídicas). */
export function mergeDomains(extra?: Partial<DomainMap>): DomainMap {
  const out = {} as DomainMap;
  for (const c of Object.keys(OFFICIAL_DOMAINS) as LegalSourceCategory[]) out[c] = [...new Set([...OFFICIAL_DOMAINS[c], ...(extra?.[c] ?? [])])];
  return out;
}

function allowedDomains(categories: LegalSourceCategory[], map: DomainMap) {
  return [...new Set(categories.flatMap((category) => map[category]))];
}

function officialUrl(value: string, domains: string[]) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      (!url.port || url.port === "443") &&
      domains.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`))
    )
      ? url
      : null;
  } catch {
    return null;
  }
}

async function verifySourceUrl(value: string, domains: string[], fetchImpl: typeof fetch) {
  let url = officialUrl(value, domains);
  if (!url) return false;
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: "GET",
        redirect: "manual",
        headers: { Range: "bytes=0-0" },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      return false;
    }
    if (response.status >= 200 && response.status < 300) {
      await response.body?.cancel().catch(() => {});
      return true;
    }
    await response.body?.cancel().catch(() => {});
    if (response.status < 300 || response.status > 399 || redirects === 3) return false;
    const location = response.headers.get("location");
    if (!location) return false;
    try {
      url = officialUrl(new URL(location, url).toString(), domains);
    } catch {
      return false;
    }
    if (!url) return false;
  }
  return false;
}

function citationsFrom(response: ResearchResponse) {
  const citations: { url: string; title: string }[] = [];
  for (const item of response.output ?? []) {
    for (const content of item.content ?? []) {
      for (const annotation of content.annotations ?? []) {
        if (annotation.type !== "url_citation") continue;
        const citation = annotation.url_citation;
        const url = citation?.url ?? annotation.url;
        if (url) citations.push({ url, title: citation?.title ?? annotation.title ?? url });
      }
    }
    for (const source of item.action?.sources ?? []) {
      if (source.url) citations.push({ url: source.url, title: source.title ?? source.url });
    }
  }
  return citations;
}

type Citation = { url: string; title: string };

function openRouterCitations(raw: unknown): Citation[] {
  const data = raw as { choices?: { message?: { annotations?: { type?: string; url_citation?: { url?: string; title?: string } }[] } }[] };
  const out: Citation[] = [];
  for (const a of data.choices?.[0]?.message?.annotations ?? []) {
    const url = a.url_citation?.url;
    if (a.type === "url_citation" && url) out.push({ url, title: a.url_citation?.title || url });
  }
  return out;
}

function anthropicCitations(raw: unknown): Citation[] {
  const data = raw as { content?: { type?: string; content?: unknown; citations?: { url?: string; title?: string }[] }[] };
  const out: Citation[] = [];
  for (const block of data.content ?? []) {
    if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
      for (const r of block.content as { type?: string; url?: string; title?: string }[]) if (r.url) out.push({ url: r.url, title: r.title || r.url });
    }
    for (const c of block.citations ?? []) if (c.url) out.push({ url: c.url, title: c.title || c.url });
  }
  return out;
}

type Usage = { model?: string; input: number; output: number };

type ResearchCall = {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  citations: (raw: unknown) => Citation[];
  usage: (raw: unknown) => Usage;
};

function researchRequest(provider: ResearchProvider, key: string, model: string, input: string, domains: string[]): ResearchCall {
  if (provider === "openrouter") {
    return {
      url: "https://openrouter.ai/api/v1/chat/completions",
      headers: { Authorization: "Bearer " + key, "X-Title": "JusLegis" },
      body: { model, messages: [{ role: "user", content: input }], plugins: [{ id: "web", max_results: 8, include_domains: domains }] },
      citations: openRouterCitations,
      usage: (raw: unknown): Usage => {
        const d = raw as { model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number } };
        return { model: d.model, input: d.usage?.prompt_tokens ?? 0, output: d.usage?.completion_tokens ?? 0 };
      },
    };
  }
  if (provider === "anthropic") {
    return {
      url: "https://api.anthropic.com/v1/messages",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: { model, max_tokens: 2048, messages: [{ role: "user", content: input }], tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 5, allowed_domains: domains }] },
      citations: anthropicCitations,
      usage: (raw: unknown): Usage => {
        const d = raw as { model?: string; usage?: { input_tokens?: number; output_tokens?: number } };
        return { model: d.model, input: d.usage?.input_tokens ?? 0, output: d.usage?.output_tokens ?? 0 };
      },
    };
  }
  return {
    url: "https://api.openai.com/v1/responses",
    headers: { Authorization: "Bearer " + key },
    body: { model, input, tools: [{ type: "web_search", filters: { allowed_domains: domains } }], tool_choice: "required", store: false },
    citations: (raw: unknown) => citationsFrom(raw as ResearchResponse),
    usage: (raw: unknown): Usage => {
      const d = raw as ResearchResponse;
      return { model: d.model, input: d.usage?.input_tokens ?? 0, output: d.usage?.output_tokens ?? 0 };
    },
  };
}

export async function searchOfficialLegalSources(opts: {
  /** Fornecedor da pesquisa (OpenAI, OpenRouter ou Anthropic). Padrão: OpenAI. */
  provider?: ResearchProvider;
  /** Domínios oficiais extras, cadastrados no painel. */
  extraDomains?: Partial<DomainMap>;
  model: string;
  topic: string;
  petitionType: string;
  area: string;
  categories: LegalSourceCategory[];
  fetchImpl?: typeof fetch;
}): Promise<LegalResearchResult> {
  const provider = opts.provider ?? "openai";
  const key = await getAiKey(provider);
  if (!key) return { ok: false, code: "not_configured" };
  if (!opts.model) return { ok: false, code: "no_model" };

  const map = mergeDomains(opts.extraDomains);
  const domains = allowedDomains(opts.categories, map);
  if (!domains.length) return { ok: false, code: "no_sources" };
  const input = [
    "Pesquise fontes jurídicas brasileiras oficiais para o tema informado. Use somente os domínios oficiais permitidos.",
    "Não responda com aconselhamento jurídico, não invente normas ou precedentes e não trate consulta processual.",
    `Área: ${opts.area || "não informada"}. Tipo de peça: ${opts.petitionType || "não informado"}.`,
    `Tema jurídico (sem dados pessoais): ${opts.topic.trim()}`,
    "Retorne uma breve indicação do material oficial encontrado com citações de URL.",
  ].join("\n");

  const request = researchRequest(provider, key, opts.model, input, domains);
  let response: Response;
  try {
    response = await (opts.fetchImpl ?? fetch)(request.url, {
      method: "POST",
      headers: { ...request.headers, "Content-Type": "application/json" },
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    return { ok: false, code: "network" };
  }
  if (!response.ok) return { ok: false, code: "upstream" };

  const data = (await response.json().catch(() => ({}))) as unknown;
  const usage = request.usage(data);
  const citations = request.citations(data).filter((source) => officialUrl(source.url, domains));
  const seen = new Set<string>();
  const candidates = citations.filter((source) => {
    const url = officialUrl(source.url, domains);
    if (!url || seen.has(url.toString()) || seen.size >= 8) return false;
    seen.add(url.toString());
    return true;
  });
  const verified = (await Promise.all(candidates.map(async (source) => {
    const url = officialUrl(source.url, domains);
    if (!url || !(await verifySourceUrl(url.toString(), domains, opts.fetchImpl ?? fetch))) return null;
    const category = opts.categories.some((candidate) => candidate !== "legislation" && map[candidate].some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`)))
      ? "case_law"
      : "legislation";
    return { title: source.title.slice(0, 300), url: url.toString(), category, verified_at: new Date().toISOString() } as VerifiedLegalSource;
  }))).filter((source): source is VerifiedLegalSource => !!source);
  if (!verified.length) return { ok: false, code: "no_sources" };

  return {
    ok: true,
    model: usage.model ?? opts.model,
    sources: verified,
    inputTokens: usage.input,
    outputTokens: usage.output,
  };
}
