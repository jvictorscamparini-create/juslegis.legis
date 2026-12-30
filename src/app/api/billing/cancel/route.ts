import { NextResponse } from "next/server";
import { apiRequireUser, jsonError } from "@/lib/auth";
import { mpRequest, type MpPreapproval } from "@/lib/mercadopago";
import { cancelInterRec } from "@/lib/inter";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST() {
  const auth = await apiRequireUser();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  const { data: subscription } = await supabase
    .from("subscriptions")
    .select("id,provider,mp_preapproval_id,inter_id_rec,environment,status")
    .eq("user_id", user.id)
    .eq("status", "authorized")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string; provider: string; mp_preapproval_id: string | null; inter_id_rec: string | null; environment: string; status: string }>();
  const env = subscription?.environment === "prod" ? "prod" : "test";

  // Inter: cancela a recorrência do Pix Automático. Nenhuma cobrança nova é criada depois disso.
  if (subscription?.provider === "inter" && subscription.inter_id_rec) {
    const res = await cancelInterRec(env, subscription.inter_id_rec);
    if (!res.ok || res.data.status !== "CANCELADA") return jsonError(502, "O Inter não confirmou o cancelamento.");
    const admin = createAdminClient();
    if (!admin) return jsonError(503, "Cancelamento confirmado, mas não foi possível atualizar o registro local.");
    const { error } = await admin.from("subscriptions").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", subscription.id);
    if (error) return jsonError(503, "O Inter confirmou o cancelamento, mas o registro local não foi atualizado. Tente de novo.");
    return NextResponse.json({ ok: true });
  }
  if (!subscription?.mp_preapproval_id) return jsonError(404, "Nenhuma assinatura ativa foi encontrada.");

  // Cancela no ambiente em que a assinatura foi criada.
  const result = await mpRequest<MpPreapproval>(env, `/preapproval/${encodeURIComponent(subscription.mp_preapproval_id)}`, {
    method: "PUT",
    body: { status: "cancelled" },
  });
  if (!result.ok) return jsonError(502, "Não foi possível confirmar o cancelamento no Mercado Pago.");
  if (result.data.status !== "cancelled") return jsonError(502, "O Mercado Pago não confirmou o cancelamento.");

  const admin = createAdminClient();
  if (!admin) return jsonError(503, "Cancelamento confirmado, mas não foi possível atualizar o registro local.");
  const { error } = await admin
    .from("subscriptions")
    .update({ status: "cancelled", updated_at: new Date().toISOString() })
    .eq("mp_preapproval_id", subscription.mp_preapproval_id)
    .eq("user_id", user.id)
    .eq("environment", env);
  if (error) return jsonError(503, "Cancelamento confirmado, mas não foi possível atualizar o registro local.");
  return NextResponse.json({ ok: true });
}
