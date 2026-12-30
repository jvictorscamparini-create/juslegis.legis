import { NextResponse } from "next/server";
import { cronToken, sameToken } from "@/lib/cron-token";
import { runInterCycle } from "@/lib/inter-billing";
import { loadAllSettings } from "@/lib/runtime";
import { createAdminClient } from "@/lib/supabase/admin";
import { isBillingEnabled } from "@/lib/env";

/**
 * Ciclo diário das assinaturas do Inter, chamado pelo agendador da Cloudflare (uma vez por dia).
 * Com as cobranças desligadas, só confere status: não cria cobrança nova.
 */
export async function POST(request: Request) {
  const expected = await cronToken(process.env.APP_SECRETS_KEY);
  if (!sameToken(request.headers.get("x-ciclo-token"), expected)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  const [settings, admin] = [await loadAllSettings(), createAdminClient()];
  if (!settings || !admin) return NextResponse.json({ error: "Servidor sem configuração completa." }, { status: 503 });
  const billingOn = isBillingEnabled(settings.billing.enabled);
  const report = await runInterCycle(admin, billingOn ? settings : { ...settings, plan: { ...settings.plan, price_brl: null } });
  return NextResponse.json({ ok: true, billingOn, ...report });
}
