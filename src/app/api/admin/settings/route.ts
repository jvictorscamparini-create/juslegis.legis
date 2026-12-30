import { NextResponse } from "next/server";
import { z } from "zod";
import { apiRequireAdmin, jsonError } from "@/lib/auth";
import { applyBillingChange } from "@/lib/billing-env";
import { DEFAULT_SETTINGS, isSettingKey, mergeSettings, parseSetting, type BillingProvider, type Settings } from "@/lib/settings";
import { resolveMpEnvironment } from "@/lib/env";
import { interMissing } from "@/lib/inter";

const bodySchema = z.object({ key: z.string(), value: z.unknown(), confirm: z.string().max(40).optional() });

export async function GET() {
  const auth = await apiRequireAdmin();
  if (!auth.ok) return auth.response;
  const { data, error } = await auth.ctx.supabase.from("admin_settings").select("key,value");
  if (error) return jsonError(500, "Não foi possível ler as configurações.");
  return NextResponse.json({ settings: mergeSettings(data) });
}

/** Grava uma chave de configuração. Validação no servidor, RLS de admin no banco e registro no log. */
export async function PUT(request: Request) {
  const auth = await apiRequireAdmin();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success || !isSettingKey(body.data.key)) return jsonError(400, "Configuração desconhecida.");
  const key = body.data.key;

  const { data: current } = await supabase.from("admin_settings").select("value").eq("key", key).maybeSingle();
  let value = body.data.value;
  // O ID do plano no Mercado Pago só é alterado pela sincronização, nunca pelo formulário.
  if (key === "plan" && value && typeof value === "object") {
    const cur = (current?.value ?? {}) as { mp_plan_id?: string | null; mp_plan_id_prod?: string | null };
    value = { ...value, mp_plan_id: cur.mp_plan_id ?? null, mp_plan_id_prod: cur.mp_plan_id_prod ?? null };
  }
  // O momento em que os cadastros foram fechados é marcado pelo servidor.
  if (key === "security" && value && typeof value === "object") {
    const before = (current?.value ?? {}) as { signup_open?: boolean; signup_closed_at?: string | null };
    const open = (value as { signup_open?: boolean }).signup_open !== false;
    const closedAt = open ? null : before.signup_open === false && before.signup_closed_at ? before.signup_closed_at : new Date().toISOString();
    value = { ...value, signup_closed_at: closedAt };
  }
  const parsed = parseSetting(key, value);
  if (!parsed.success) {
    return jsonError(422, "Valores inválidos.", { issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
  }
  let finalValue: unknown = parsed.data;
  let action = "settings.update";
  // Troca de ambiente do Mercado Pago: confirmação, teste de produção recente e cobranças desligadas.
  if (key === "billing") {
    const beforeParsed = parseSetting("billing", current?.value ?? DEFAULT_SETTINGS.billing);
    const before = (beforeParsed.success ? beforeParsed.data : DEFAULT_SETTINGS.billing) as Settings["billing"];
    const next = parsed.data as Settings["billing"];
    let lastProdCheckOkAt: string | null = null;
    if (next.environment === "prod" && before.environment !== "prod") {
      const { data: check } = await supabase
        .from("integration_checks")
        .select("ok,created_at")
        .eq("service", next.provider === "inter" ? "inter_prod" : "mp_prod")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle<{ ok: boolean; created_at: string }>();
      lastProdCheckOkAt = check?.ok ? check.created_at : null;
    }
    let readyProviders: BillingProvider[] = ["mercadopago"];
    // O Inter precisa estar pronto no ambiente que vai valer: ao escolher o banco e a cada troca de ambiente.
    if (next.provider === "inter" && (before.provider !== "inter" || next.environment !== before.environment)) {
      const env = resolveMpEnvironment(next.environment);
      const [{ data: interRow }, { data: check }] = await Promise.all([
        supabase.from("admin_settings").select("value").eq("key", "inter").maybeSingle(),
        supabase
          .from("integration_checks")
          .select("ok,created_at")
          .eq("service", env === "prod" ? "inter_prod" : "inter_test")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle<{ ok: boolean; created_at: string }>(),
      ]);
      const interSettings = mergeSettings(interRow ? [{ key: "inter", value: interRow.value }] : []).inter;
      const missing = await interMissing(env, interSettings, check ? { ok: check.ok, at: check.created_at } : null);
      if (missing.length) return jsonError(409, `O Inter ainda não está pronto. Falta: ${missing.join("; ")}. Nada foi alterado.`);
      readyProviders = ["mercadopago", "inter"];
    }
    const change = applyBillingChange(before, next, { confirm: body.data.confirm, lastProdCheckOkAt, readyProviders });
    if (!change.ok) return jsonError(change.status, change.message);
    finalValue = change.value;
    if (change.environmentChanged) action = "billing.environment";
  }

  const { error } = await supabase
    .from("admin_settings")
    .upsert({ key, value: finalValue, updated_at: new Date().toISOString(), updated_by: user.id });
  if (error) return jsonError(500, "Não foi possível gravar a configuração.");

  await supabase.from("admin_audit_log").insert({
    actor_id: user.id,
    action,
    target: key,
    before: current?.value ?? null,
    after: finalValue,
  });
  return NextResponse.json({ ok: true, value: finalValue });
}
