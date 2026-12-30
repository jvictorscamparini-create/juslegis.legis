import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MpEnvironment } from "@/lib/env";
import {
  addDays,
  daysUntil,
  getInterCob,
  getInterCobr,
  getInterRec,
  interChargeToPaymentStatus,
  isInChargeWindow,
  nextDateAfterPayment,
  nextSubscriptionStatus,
  putInterCobr,
  statusAfterApprovedCharge,
  todayInBrazil,
  type InterCobr,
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

function envOf(value: string | null | undefined): MpEnvironment {
  return value === "prod" ? "prod" : "test";
}

/**
 * Confere uma assinatura do Inter: a recorrência (autorizada, recusada, cancelada) e o primeiro pagamento.
 * O acesso só é liberado com a recorrência APROVADA e o primeiro Pix CONCLUIDA. Se o Inter não responder,
 * nada muda; cancelada continua cancelada e pausada só volta com uma mensalidade paga.
 */
export async function syncInterSubscription(admin: SupabaseClient, sub: InterSubscription): Promise<string> {
  if (!sub.inter_id_rec) return "sem recorrência";
  const env = envOf(sub.environment);
  const rec = await getInterRec(env, sub.inter_id_rec);
  if (!rec.ok) return `falha ao consultar a recorrência: ${rec.message}`;
  let firstPaid: boolean | null = true;
  if (sub.inter_first_txid) {
    const cob = await getInterCob(env, sub.inter_first_txid);
    if (cob.ok) {
      const payment = interChargeToPaymentStatus(cob.data.status);
      firstPaid = payment === "approved";
      const { error } = await admin.from("payments").upsert(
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
      if (error) return `falha ao gravar o primeiro pagamento: ${error.message}`;
    } else {
      firstPaid = null;
    }
  }
  const status = nextSubscriptionStatus(sub.status, rec.data.status, firstPaid);
  if (status === null) return "falha ao consultar o primeiro Pix; nada foi alterado";
  const next = sub.next_payment_date ?? rec.data.calendario?.dataInicial ?? null;
  const { error } = await admin
    .from("subscriptions")
    .update({ status, next_payment_date: next, updated_at: new Date().toISOString() })
    .eq("id", sub.id);
  if (error) return `falha ao gravar a assinatura: ${error.message}`;
  return `recorrência ${rec.data.status}${firstPaid === false ? ", primeiro Pix ainda não pago" : ""}`;
}

/** Confere uma assinatura pelo idRec (usado pelos avisos do Inter). */
export async function syncInterByRec(admin: SupabaseClient, idRec: string): Promise<string> {
  const { data } = await admin.from("subscriptions").select(SUB_COLUMNS).eq("inter_id_rec", idRec).maybeSingle<InterSubscription>();
  return data ? syncInterSubscription(admin, data) : "recorrência desconhecida";
}

/** Grava uma mensalidade já consultada no Inter e atualiza a assinatura dona dela. */
async function applyCharge(admin: SupabaseClient, sub: InterSubscription, txid: string, cobr: InterCobr): Promise<string> {
  const env = envOf(sub.environment);
  const payment = interChargeToPaymentStatus(cobr.status);
  const due = (cobr.calendario?.dataDeVencimento ?? sub.next_payment_date ?? todayInBrazil()).slice(0, 10);
  const { error: payError } = await admin.from("payments").upsert(
    {
      mp_payment_id: txid,
      provider: "inter",
      user_id: sub.user_id,
      amount: cobr.valor?.original ? Number(cobr.valor.original) : null,
      status: payment,
      environment: env,
      due_date: due,
    },
    { onConflict: "mp_payment_id" },
  );
  if (payError) return `falha ao gravar a cobrança: ${payError.message}`;

  let update: Record<string, unknown> | null = null;
  if (payment === "approved") {
    // Idempotente: repetir não avança duas vezes, e quem cancelou continua cancelado.
    update = { status: statusAfterApprovedCharge(sub.status), next_payment_date: nextDateAfterPayment(sub.next_payment_date, due) };
  } else if (payment === "rejected" && sub.status !== "cancelled") {
    // Pix Automático não pago depois das novas tentativas: o acesso pausa até um novo pagamento.
    update = { status: "paused" };
  }
  if (update) {
    const { error } = await admin.from("subscriptions").update({ ...update, updated_at: new Date().toISOString() }).eq("id", sub.id);
    if (error) return `falha ao gravar a assinatura: ${error.message}`;
  }
  return `cobrança ${cobr.status}`;
}

/**
 * Confere uma mensalidade pelo txid. Usa o ambiente do pagamento já registrado; o ambiente ativo
 * serve só de último recurso, para um aviso de algo que ainda não conhecemos.
 */
export async function syncInterCharge(admin: SupabaseClient, fallbackEnv: MpEnvironment, txid: string): Promise<string> {
  const { data: known } = await admin.from("payments").select("environment").eq("mp_payment_id", txid).maybeSingle<{ environment: string }>();
  const env = known ? envOf(known.environment) : fallbackEnv;
  const cobr = await getInterCobr(env, txid);
  if (!cobr.ok) return `falha ao consultar a cobrança: ${cobr.message}`;
  const { data: sub } = await admin.from("subscriptions").select(SUB_COLUMNS).eq("inter_id_rec", cobr.data.idRec).maybeSingle<InterSubscription>();
  if (!sub) return "cobrança de recorrência desconhecida";
  return applyCharge(admin, sub, txid, cobr.data);
}

/**
 * Ciclo diário do Inter:
 * 1. confere as assinaturas que esperam autorização e as ativas (para pegar cancelamentos sem aviso);
 * 2. cria a mensalidade quando faltam de 3 a 9 dias para o vencimento; se a janela passou sem cobrança,
 *    move o vencimento para daqui a 3 dias e cobra;
 * 3. confere as mensalidades ainda em aberto.
 * price null (cobranças desligadas) pula o passo 2.
 */
export async function runInterCycle(admin: SupabaseClient, settings: Settings, now = new Date()) {
  const report = { checked: 0, created: 0, charges: 0, errors: [] as string[] };
  const today = todayInBrazil(now);

  const { data: tracked } = await admin
    .from("subscriptions")
    .select(SUB_COLUMNS)
    .eq("provider", "inter")
    .in("status", ["pending", "authorized"])
    .limit(500);
  for (const sub of (tracked ?? []) as InterSubscription[]) {
    const r = await syncInterSubscription(admin, sub);
    report.checked++;
    if (r.startsWith("falha")) report.errors.push(r);
  }

  const price = settings.plan.price_brl;
  const { agencia, conta } = settings.inter;
  const { data: active } = await admin.from("subscriptions").select(SUB_COLUMNS).eq("provider", "inter").eq("status", "authorized").limit(500);
  for (const sub of (active ?? []) as InterSubscription[]) {
    if (!sub.inter_id_rec || !sub.next_payment_date || !price) continue;
    let due = sub.next_payment_date.slice(0, 10);
    if (daysUntil(due, today) < 3) {
      // A janela passou. Se a mensalidade desse vencimento já existe, o passo 3 cuida dela.
      const { data: existing } = await admin
        .from("payments")
        .select("mp_payment_id")
        .eq("provider", "inter")
        .eq("user_id", sub.user_id)
        .eq("due_date", due)
        .limit(1);
      if (existing?.length) continue;
      due = addDays(today, 3);
      const { error } = await admin.from("subscriptions").update({ next_payment_date: due, updated_at: new Date().toISOString() }).eq("id", sub.id);
      if (error) {
        report.errors.push(`novo vencimento: ${error.message}`);
        continue;
      }
      sub.next_payment_date = due;
    } else if (!isInChargeWindow(due, today)) {
      continue;
    }
    const env = envOf(sub.environment);
    const res = await putInterCobr(env, { idRec: sub.inter_id_rec, dueDate: due, amount: price, info: `${settings.general.site_name} — mensalidade`, agencia, conta });
    if (!res.ok) {
      report.errors.push(`cobrança de ${due}: ${res.message}`);
      continue;
    }
    // Uma mensalidade que já voltou paga (aviso perdido) avança a assinatura aqui mesmo.
    const r = await applyCharge(admin, sub, res.data.txid, res.data);
    if (r.startsWith("falha")) report.errors.push(r);
    else report.created++;
  }

  const { data: open } = await admin.from("payments").select("mp_payment_id,environment").eq("provider", "inter").eq("status", "pending").not("due_date", "is", null).limit(500);
  for (const p of open ?? []) {
    const r = await syncInterCharge(admin, envOf(p.environment), p.mp_payment_id);
    report.charges++;
    if (r.startsWith("falha")) report.errors.push(r);
  }
  return report;
}
