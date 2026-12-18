import { NextResponse } from "next/server";
import { z } from "zod";
import { apiRequireAdmin, jsonError } from "@/lib/auth";
import { testAi } from "@/lib/connection-tests";
import { canStoreSecrets, saveSecret, SECRET_LIMITS, storageProblems, type SecretName } from "@/lib/secrets";
import { AI_PROVIDER_INFO, AI_PROVIDERS, mergeSettings, parseSetting } from "@/lib/settings";

// "Cole a chave e use": salva a chave do fornecedor de IA e, se pedido, passa a usá-lo com um modelo
// padrão já preenchido. Em seguida faz um teste real e devolve o resultado.

const schema = z.object({
  provider: z.enum(AI_PROVIDERS),
  key: z.string().trim().max(SECRET_LIMITS.max).regex(/^\S*$/, "A chave não pode ter espaços.").optional(),
  activate: z.boolean().default(true),
});

export async function POST(request: Request) {
  const auth = await apiRequireAdmin();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return jsonError(400, body.error.issues[0]?.message ?? "Dados inválidos.");
  const { provider, key, activate } = body.data;
  const info = AI_PROVIDER_INFO[provider];

  if (key) {
    if (key.length < SECRET_LIMITS.min) return jsonError(400, "A chave parece curta demais. Confira se copiou inteira.");
    if (!canStoreSecrets()) return jsonError(503, `Falta configurar no servidor: ${storageProblems().join("; ")}.`);
    const saved = await saveSecret(info.secret as SecretName, key, user.id);
    if (!saved.ok) return jsonError(500, saved.message);
    await supabase.from("admin_audit_log").insert({ actor_id: user.id, action: "secret.update", target: info.secret, before: null, after: { last4: key.slice(-4) } });
  }

  const { data } = await supabase.from("admin_settings").select("key,value");
  const settings = mergeSettings(data);
  let config = settings.ai_model;
  if (activate) {
    const sameProvider = config.provider === provider;
    const next = {
      ...config,
      provider,
      model: sameProvider && config.model ? config.model : info.example,
      // A pesquisa em fontes oficiais acompanha o fornecedor principal quando ele sabe pesquisar.
      research_provider: "" as const,
      research_model: sameProvider ? config.research_model : "",
    };
    const parsed = parseSetting("ai_model", next);
    if (!parsed.success) return jsonError(422, "Configuração de IA inválida.");
    const { error } = await supabase.from("admin_settings").upsert({ key: "ai_model", value: parsed.data, updated_at: new Date().toISOString(), updated_by: user.id });
    if (error) return jsonError(500, "A chave foi salva, mas não foi possível ativar o fornecedor.");
    await supabase.from("admin_audit_log").insert({ actor_id: user.id, action: "settings.update", target: "ai_model", before: config, after: parsed.data });
    config = parsed.data;
  }

  const result = await testAi(config);
  await supabase.from("integration_checks").insert({ service: "openai", ok: result.ok, detail: result.detail, checked_by: user.id });
  return NextResponse.json({ ok: result.ok, detail: result.detail, model: config.model, provider: config.provider, checkedAt: new Date().toISOString() });
}
