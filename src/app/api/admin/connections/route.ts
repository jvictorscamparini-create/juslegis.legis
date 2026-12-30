import { NextResponse } from "next/server";
import { z } from "zod";
import { apiRequireAdmin, jsonError } from "@/lib/auth";
import { CONNECTION_KINDS, LEGAL_CATEGORIES, toPublic } from "@/lib/connections";
import { deleteConnection, loadConnections, saveConnection } from "@/lib/connections-store";
import { SECRET_LIMITS } from "@/lib/secrets";

// Conexões do painel (servidores MCP, APIs e fontes jurídicas). Somente Administrador Geral.
// A chave vai direto ao servidor, é cifrada e nunca volta; o log registra só o nome e os 4 últimos caracteres.

const saveSchema = z.object({
  id: z.string().max(64).optional(),
  kind: z.enum(CONNECTION_KINDS),
  name: z.string().trim().min(1, "Dê um nome.").max(80),
  url: z.string().trim().min(1, "Informe o endereço.").max(400),
  category: z.enum(LEGAL_CATEGORIES).optional(),
  header: z.string().trim().max(60).optional(),
  prefix: z.string().max(30).optional(),
  enabled: z.boolean().optional(),
  for_subscribers: z.boolean().optional(),
  notes: z.string().trim().max(400).optional(),
  secret: z.string().trim().max(SECRET_LIMITS.max).regex(/^\S*$/, "A chave não pode ter espaços.").optional(),
  removeSecret: z.boolean().optional(),
});

export async function GET() {
  const auth = await apiRequireAdmin();
  if (!auth.ok) return auth.response;
  return NextResponse.json({ connections: (await loadConnections(true)).map(toPublic) });
}

export async function POST(request: Request) {
  const auth = await apiRequireAdmin();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const body = saveSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return jsonError(400, body.error.issues[0]?.message ?? "Dados inválidos.");
  const saved = await saveConnection(body.data, user.id);
  if (!saved.ok) return jsonError(422, saved.message);
  await supabase.from("admin_audit_log").insert({
    actor_id: user.id,
    action: body.data.id ? "connection.update" : "connection.create",
    target: `${saved.connection.kind}:${saved.connection.name}`,
    before: null,
    after: { url: saved.connection.url, enabled: saved.connection.enabled, last4: saved.connection.last4 },
  });
  return NextResponse.json({ ok: true, connection: toPublic(saved.connection) });
}

export async function DELETE(request: Request) {
  const auth = await apiRequireAdmin();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const body = z.object({ id: z.string().max(64) }).safeParse(await request.json().catch(() => null));
  if (!body.success) return jsonError(400, "Conexão inválida.");
  const removed = await deleteConnection(body.data.id, user.id);
  if (!removed) return jsonError(404, "Conexão não encontrada.");
  await supabase.from("admin_audit_log").insert({ actor_id: user.id, action: "connection.delete", target: `${removed.kind}:${removed.name}`, before: { url: removed.url }, after: null });
  return NextResponse.json({ ok: true });
}
