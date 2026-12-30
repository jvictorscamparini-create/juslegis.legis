import { NextResponse } from "next/server";
import { syncInterByRec, syncInterCharge } from "@/lib/inter-billing";
import { activeMpEnvironment } from "@/lib/site-config";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Avisos do Inter (recorrências e cobranças recorrentes do Pix Automático).
 * O corpo do aviso só diz o que mudou: cada idRec e txid é reconsultado no Inter antes de atualizar
 * assinaturas e pagamentos, então um aviso falso não libera acesso. Todos os avisos ficam registrados.
 */
export async function POST(request: Request) {
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "Webhook não configurado." }, { status: 503 });
  const raw = await request.text().catch(() => "");
  if (raw.length > 65_536) return NextResponse.json({ error: "Aviso grande demais." }, { status: 413 });
  let payload: unknown = null;
  try {
    payload = JSON.parse(raw);
  } catch {
    payload = null;
  }
  if (!payload || typeof payload !== "object") return NextResponse.json({ ok: true, ignored: "corpo vazio" });

  const recs = new Set<string>();
  const txids = new Set<string>();
  const walk = (v: unknown, depth = 0) => {
    if (depth > 4 || !v || typeof v !== "object") return;
    if (Array.isArray(v)) return v.slice(0, 50).forEach((x) => walk(x, depth + 1));
    const o = v as Record<string, unknown>;
    if (typeof o.idRec === "string" && /^[A-Za-z0-9]{29}$/.test(o.idRec)) recs.add(o.idRec);
    if (typeof o.txid === "string" && /^[A-Za-z0-9]{26,35}$/.test(o.txid) && typeof o.idRec === "string") txids.add(o.txid);
    for (const k of Object.keys(o)) walk(o[k], depth + 1);
  };
  walk(payload);

  // Chave fixa por conteúdo: um reenvio idêntico do mesmo aviso é reconhecido e não é processado de novo.
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
  const eventKey = `inter:${hash}`;
  const { data: event, error: eventError } = await admin
    .from("webhook_events")
    .insert({ provider: "inter", event_key: eventKey, type: txids.size ? "cobr" : "rec", signature_valid: false, payload })
    .select("id")
    .single();

  if (eventError?.code === "23505") return NextResponse.json({ ok: true, ignored: "aviso repetido" });
  if (!recs.size && !txids.size) return NextResponse.json({ ok: true, ignored: "nada a conferir" });

  const env = await activeMpEnvironment();
  const results: string[] = [];
  for (const idRec of [...recs].slice(0, 20)) results.push(await syncInterByRec(admin, idRec));
  for (const txid of [...txids].slice(0, 20)) results.push(await syncInterCharge(admin, env, txid));
  if (event) await admin.from("webhook_events").update({ result: results.join("; ").slice(0, 500) || "nada a conferir" }).eq("id", event.id);
  return NextResponse.json({ ok: true });
}
