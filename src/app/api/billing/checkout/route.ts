import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { addMonths, normalizeCpf, cancelInterRec, startInterSubscription, todayInBrazil } from "@/lib/inter";
import { apiRequireUser, jsonError } from "@/lib/auth";
import { isBillingEnabled, resolveMpEnvironment } from "@/lib/env";
import { brandName, publicSiteUrl } from "@/lib/site-config";
import { mpRequest, type MpPreapproval } from "@/lib/mercadopago";
import { loadAllSettings } from "@/lib/runtime";
import { createAdminClient } from "@/lib/supabase/admin";

const interBody = z.object({ cpf: z.string().max(20), name: z.string().trim().min(3).max(140) });

/**
 * Inicia a assinatura mensal no banco escolhido no painel.
 * - Mercado Pago: devolve o endereço do checkout. O acesso só é liberado quando o webhook confirmar o status.
 * - Inter: devolve o Pix Copia e Cola da Jornada 3 (primeiro mês pago agora e autorização do Pix Automático).
 *   O acesso só é liberado quando o Inter confirmar a recorrência aprovada e o primeiro Pix pago.
 */
export async function POST(request: Request) {
  const auth = await apiRequireUser();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  const settings = await loadAllSettings();
  const admin = createAdminClient();
  if (!settings || !admin) return jsonError(503, "Servidor sem configuração completa. Nenhuma cobrança foi iniciada.");
  if (!isBillingEnabled(settings.billing.enabled)) {
    return jsonError(503, "As assinaturas ainda não estão abertas. Nenhuma cobrança foi iniciada.");
  }
  const plan = settings.plan;
  if (!plan.available || !plan.price_brl) return jsonError(409, "O plano ainda não está disponível para novas assinaturas.");

  const { data: existing } = await supabase
    .from("subscriptions")
    .select("status")
    .eq("user_id", user.id)
    .eq("status", "authorized")
    .maybeSingle();
  if (existing) return jsonError(409, "Você já possui uma assinatura ativa.");

  const env = resolveMpEnvironment(settings.billing.environment);

  if (settings.billing.provider === "inter") {
    const body = interBody.safeParse(await request.json().catch(() => null));
    const cpf = body.success ? normalizeCpf(body.data.cpf) : null;
    if (!body.success || !cpf) return jsonError(422, "Informe um CPF válido e o nome completo. O Pix Automático exige os dois.");
    const { inter } = settings;
    if (!inter.pix_key) return jsonError(503, "A chave Pix do Inter não foi configurada. Nenhuma cobrança foi iniciada.");
    // Um Pix anterior ainda não pago é cancelado no Inter antes de gerar outro, para não deixar recorrência solta.
    const { data: stale } = await admin
      .from("subscriptions")
      .select("id,inter_id_rec,environment")
      .eq("user_id", user.id)
      .eq("provider", "inter")
      .eq("status", "pending");
    for (const old of stale ?? []) {
      if (old.inter_id_rec) {
        const cancelled = await cancelInterRec(old.environment === "prod" ? "prod" : "test", old.inter_id_rec);
        if (!cancelled.ok && cancelled.status !== 404) return jsonError(502, "Não foi possível cancelar o Pix anterior no Inter. Tente de novo em instantes.");
      }
      await admin.from("subscriptions").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", old.id);
    }
    const brand = await brandName();
    const started = await startInterSubscription(env, {
      userId: user.id,
      cpf,
      name: body.data.name,
      amount: plan.price_brl,
      pixKey: inter.pix_key,
      description: `${brand} assinatura mensal`,
      firstRecurringDate: addMonths(todayInBrazil(), 1),
    });
    if (!started.ok) return jsonError(502, `O Inter não criou a assinatura: ${started.message}. Nenhuma cobrança foi feita.`);
    const { error: insertError } = await admin.from("subscriptions").insert({
      user_id: user.id,
      provider: "inter",
      inter_id_rec: started.data.idRec,
      inter_first_txid: started.data.txid,
      status: "pending",
      environment: env,
      updated_at: new Date().toISOString(),
    });
    if (insertError) {
      await cancelInterRec(env, started.data.idRec);
      return jsonError(503, "Não foi possível registrar a assinatura. Nenhuma cobrança foi feita; tente de novo.");
    }
    return NextResponse.json({ pix: started.data.pixCopiaECola });
  }

  const res = await mpRequest<MpPreapproval>(env, "/preapproval", {
    method: "POST",
    idempotencyKey: randomUUID(),
    body: {
      reason: `${await brandName()} — Assinatura mensal`,
      external_reference: user.id,
      payer_email: user.email,
      auto_recurring: { frequency: 1, frequency_type: "months", transaction_amount: plan.price_brl, currency_id: "BRL" },
      back_url: `${await publicSiteUrl()}/app/assinatura`,
      status: "pending",
    },
  });
  if (!res.ok || !res.data.init_point) {
    return jsonError(502, "O Mercado Pago não criou o checkout. Nenhuma cobrança foi iniciada.");
  }

  await admin.from("subscriptions").upsert(
    { user_id: user.id, mp_preapproval_id: res.data.id, status: "pending", environment: env, updated_at: new Date().toISOString() },
    { onConflict: "mp_preapproval_id" },
  );
  return NextResponse.json({ url: res.data.init_point });
}
