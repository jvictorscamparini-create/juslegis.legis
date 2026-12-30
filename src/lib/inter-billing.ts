import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MpEnvironment } from "@/lib/env";
import {
  addMonths,
  getInterCob,
  getInterCobr,
  getInterRec,
  interChargeToPaymentStatus,
  isInChargeWindow,
  putInterCobr,
  recToSubscriptionStatus,
  todayInBrazil,
} from "@/lib/inter";
import type { Settings } from "@/lib/settings";

// Acompanhamento das assinaturas do Inter. O status vem sempre de uma consulta ao Inter, nunca do corpo de um aviso.

type InterSubscription = {
  id: string;
  user_id: string;
  status: string;
  environment: string;
  inter_id_rec: string | null;
  inter_first_txid: string | null;
  next_payment_date: string | null;
};

const SUB_COLUMNS = "id,user_id,status,environment,inter_id_rec,inter_first_txid,next_payment_date";

/**
 * Confere uma assinatura do Inter: a recorrência (autorizada, recusada, cancelada) e o primeiro pagamento.
 * O acesso só é liberado com a recorrência APROVADA e o primeiro Pix CONCLUIDA.
 */
export async function syncInterSubscription(admin: SupabaseClient, sub: InterSubscription): Promise<string> {
  if (!sub.inter_id_rec) return "sem recorrência";
  const env: MpEnvironment = sub.environment === "prod" ? "prod" : "test";
  const rec = await getInterRec(env, sub.inter_id_rec);
  if (!rec.ok) return `falha ao consultar a recorrência: ${rec.message}`;
  let status = recToSubscriptionStatus(rec.data.status);
  let firstPaid = true;
  if (sub.inter_first_txid) {
    const cob = await getInterCob(env, sub.inter_first_txid);
    if (cob.ok) {
      const payment = interChargeToPaymentStatus(cob.data.status);
      firstPaid = payment === "approved";
      await admin.from("payments").upsert(
        {
          mp_payment_id: sub.inter_first_txid,
          provider: "inter",
          user_id: sub.user_id,
          amount: cob.data.valor?.original ? Number(cob.data.valor.original) : null,
          status: payment,
          environment: env,
        },
        { onConflict: "mp_payment_id" },
      );
    } else {
      firstPaid = false;
    }
  }
  if (status === "authorized" && !firstPaid) status = "pending";
  const next = sub.next_payment_date ?? rec.data.calendario?.dataInicial ?? null;
  await admin
    .from("subscriptions")
    .update({ status, next_payment_date: next, updated_at: new Date().toISOString() })
    .eq("id", sub.id);
  return `recorrência ${rec.data.status}${firstPaid ? "" : ", primeiro Pix ainda não pago"}`;
}

/** Confere uma assinatura pelo idRec (usado pelos avisos do Inter). */
export async function syncInterByRec(admin: SupabaseClient, idRec: string): Promise<string> {
  const { data } = await admin.from("subscriptions").select(SUB_COLUMNS).eq("inter_id_rec", idRec).maybeSingle<InterSubscription>();
  return data ? syncInterSubscription(admin, data) : "recorrência desconhecida";
}

/** Confere uma cobrança mensal pelo txid e, quando paga, avança a próxima data da assinatura. */
export async function syncInterCharge(admin: SupabaseClient, env: MpEnvironment, txid: string): Promise<string> {
  const cobr = await getInterCobr(env, txid);
  if (!cobr.ok) return `falha ao consultar a cobrança: ${cobr.message}`;
  const payment = interChargeToPaymentStatus(cobr.data.status);
  const { data: before } = await admin.from("payments").select("status").eq("mp_payment_id", txid).maybeSingle<{ status: string }>();
  const { data: sub } = await admin.from("subscriptions").select(SUB_COLUMNS).eq("inter_id_rec", cobr.data.idRec).maybeSingle<InterSubscription>();
  await admin.from("payments").upsert(
    {
      mp_payment_id: txid,
      provider: "inter",
      user_id: sub?.user_id ?? null,
      amount: cobr.data.valor?.original ? Number(cobr.data.valor.original) : null,
      status: payment,
      environment: env,
      due_date: cobr.data.calendario?.dataDeVencimento ?? null,
    },
    { onConflict: "mp_payment_id" },
  );
  if (sub && payment === "approved" && before?.status !== "approved") {
    const due = cobr.data.calendario?.dataDeVencimento ?? sub.next_payment_date ?? todayInBrazil();
    await admin
      .from("subscriptions")
      .update({ status: "authorized", next_payment_date: addMonths(due.slice(0, 10), 1), updated_at: new Date().toISOString() })
      .eq("id", sub.id);
  }
  if (sub && payment === "rejected") {
    // Pix Automático não pago depois das novas tentativas: o acesso pausa até um novo pagamento.
    await admin.from("subscriptions").update({ status: "paused", updated_at: new Date().toISOString() }).eq("id", sub.id);
  }
  return `cobrança ${cobr.data.status}`;
}

/**
 * Ciclo diário do Inter:
 * 1. confere as assinaturas que esperam autorização ou o primeiro Pix;
 * 2. cria a cobrança do mês das assinaturas ativas quando faltam de 3 a 9 dias para o vencimento;
 * 3. confere as cobranças mensais ainda em aberto.
 */
export async function runInterCycle(admin: SupabaseClient, settings: Settings, now = new Date()) {
  const report = { checked: 0, created: 0, charges: 0, errors: [] as string[] };
  const today = todayInBrazil(now);

  const { data: waiting } = await admin.from("subscriptions").select(SUB_COLUMNS).eq("provider", "inter").eq("status", "pending").limit(200);
  for (const sub of (waiting ?? []) as InterSubscription[]) {
    const r = await syncInterSubscription(admin, sub);
    report.checked++;
    if (r.startsWith("falha")) report.errors.push(r);
  }

  const price = settings.plan.price_brl;
  const { agencia, conta } = settings.inter;
  const { data: active } = await admin.from("subscriptions").select(SUB_COLUMNS).eq("provider", "inter").eq("status", "authorized").limit(500);
  for (const sub of (active ?? []) as InterSubscription[]) {
    if (!sub.inter_id_rec || !sub.next_payment_date || !price) continue;
    const due = sub.next_payment_date.slice(0, 10);
    if (!isInChargeWindow(due, today)) continue;
    const env: MpEnvironment = sub.environment === "prod" ? "prod" : "test";
    const res = await putInterCobr(env, { idRec: sub.inter_id_rec, dueDate: due, amount: price, info: `${settings.general.site_name} — mensalidade`, agencia, conta });
    if (!res.ok) {
      report.errors.push(`cobrança de ${due}: ${res.message}`);
      continue;
    }
    await admin.from("payments").upsert(
      { mp_payment_id: res.data.txid, provider: "inter", user_id: sub.user_id, amount: price, status: interChargeToPaymentStatus(res.data.status), environment: env, due_date: due },
      { onConflict: "mp_payment_id" },
    );
    report.created++;
  }

  const { data: open } = await admin.from("payments").select("mp_payment_id,environment").eq("provider", "inter").eq("status", "pending").not("due_date", "is", null).limit(500);
  for (const p of open ?? []) {
    const r = await syncInterCharge(admin, p.environment === "prod" ? "prod" : "test", p.mp_payment_id);
    report.charges++;
    if (r.startsWith("falha")) report.errors.push(r);
  }
  return report;
}
