import { NextResponse } from "next/server";
import { apiRequireUser } from "@/lib/auth";
import { syncInterSubscription } from "@/lib/inter-billing";
import { createAdminClient } from "@/lib/supabase/admin";

/** Depois de pagar o Pix, a tela de assinatura pergunta aqui se o Inter já confirmou. */
export async function GET() {
  const auth = await apiRequireUser();
  if (!auth.ok) return auth.response;
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ status: "unknown" });
  const { data: sub } = await admin
    .from("subscriptions")
    .select("id,user_id,status,environment,inter_id_rec,inter_first_txid,next_payment_date")
    .eq("user_id", auth.ctx.user.id)
    .eq("provider", "inter")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!sub) return NextResponse.json({ status: "none" });
  if (sub.status === "pending") await syncInterSubscription(admin, sub);
  const { data: fresh } = await admin.from("subscriptions").select("status").eq("id", sub.id).maybeSingle<{ status: string }>();
  return NextResponse.json({ status: fresh?.status ?? sub.status });
}
