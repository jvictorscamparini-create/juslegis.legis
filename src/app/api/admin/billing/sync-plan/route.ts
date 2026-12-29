import { NextResponse } from "next/server";
import { apiRequireAdmin, jsonError } from "@/lib/auth";
import { isBillingEnabled, resolveMpEnvironment } from "@/lib/env";
import { planIdField } from "@/lib/billing-env";
import { brandName, publicSiteUrl } from "@/lib/site-config";
import { mpRequest } from "@/lib/mercadopago";
import { mergeSettings } from "@/lib/settings";

/** Cria (ou atualiza) o plano mensal padrão no Mercado Pago. Usa o ambiente escolhido no painel. Bloqueado com as cobranças desligadas. */
export async function POST() {
  const auth = await apiRequireAdmin();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  const { data } = await supabase.from("admin_settings").select("key,value");
  const settings = mergeSettings(data);
  if (!isBillingEnabled(settings.billing.enabled)) {
    return jsonError(409, "Cobranças desligadas (ligue em Mercado Pago > Ambiente). Nada foi enviado ao Mercado Pago.");
  }
  const plan = settings.plan;
  if (!plan.price_brl) return jsonError(422, "Defina o valor mensal do plano antes de sincronizar.");

  const env = resolveMpEnvironment(settings.billing.environment);
  const field = planIdField(env);
  const currentId = plan[field] ?? null;
  const body = {
    reason: `${await brandName()} — Assinatura mensal`,
    auto_recurring: { frequency: 1, frequency_type: "months", transaction_amount: plan.price_brl, currency_id: "BRL" },
    back_url: `${await publicSiteUrl()}/app/assinatura`,
  };
  const res = currentId
    ? await mpRequest<{ id: string }>(env, `/preapproval_plan/${encodeURIComponent(currentId)}`, { method: "PUT", body })
    : await mpRequest<{ id: string }>(env, "/preapproval_plan", { method: "POST", body });
  if (!res.ok) return jsonError(502, `Mercado Pago recusou a sincronização: ${res.message}`);

  const next = { ...plan, [field]: res.data.id };
  await supabase.from("admin_settings").upsert({ key: "plan", value: next, updated_at: new Date().toISOString(), updated_by: user.id });
  await supabase.from("admin_audit_log").insert({
    actor_id: user.id,
    action: "billing.sync_plan",
    target: env,
    before: { [field]: currentId },
    after: { [field]: res.data.id, price_brl: plan.price_brl },
  });
  return NextResponse.json({ ok: true, mpPlanId: res.data.id, environment: env });
}
