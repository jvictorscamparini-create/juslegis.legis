import { NextResponse } from "next/server";
import { apiRequireAdmin, jsonError } from "@/lib/auth";
import { registerInterWebhooks } from "@/lib/inter";
import { activeMpEnvironment, publicSiteUrl } from "@/lib/site-config";

/** Cadastra no Inter o endereço dos avisos do Pix Automático, no ambiente em uso. */
export async function POST() {
  const auth = await apiRequireAdmin();
  if (!auth.ok) return auth.response;
  const env = await activeMpEnvironment();
  const url = `${await publicSiteUrl()}/api/webhooks/inter`;
  const res = await registerInterWebhooks(env, url);
  if (!res.ok) return jsonError(502, `O Inter não aceitou o endereço: ${res.message}`);
  await auth.ctx.supabase.from("admin_audit_log").insert({ actor_id: auth.ctx.user.id, action: "inter.webhook", target: env, before: null, after: { url } });
  return NextResponse.json({ ok: true, url });
}
