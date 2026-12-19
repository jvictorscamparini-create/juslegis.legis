import { NextResponse } from "next/server";
import { z } from "zod";
import { apiRequireAdmin, jsonError } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

const bodySchema = z.union([
  z.object({ id: z.uuid(), status: z.enum(["active", "blocked"]) }),
  z.object({ id: z.uuid(), role: z.enum(["admin", "user"]) }),
]);

/**
 * Bloqueia/reativa uma conta ou muda o papel (administrador ou usuário).
 * Escrita com service role porque o papel authenticated não altera profiles.status nem profiles.role.
 */
export async function PATCH(request: Request) {
  const auth = await apiRequireAdmin();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return jsonError(400, "Requisição inválida.");
  if (body.data.id === user.id) return jsonError(400, "Você não pode alterar a própria conta.");

  const admin = createAdminClient();
  if (!admin) return jsonError(503, "Service role não configurada no servidor.");
  const { data: target } = await admin.from("profiles").select("role,status").eq("id", body.data.id).maybeSingle();
  if (!target) return jsonError(404, "Usuário não encontrado.");

  if ("role" in body.data) {
    const role = body.data.role;
    if (role === target.role) return NextResponse.json({ ok: true });
    if (role === "admin" && target.status !== "active") return jsonError(409, "Reative a conta antes de torná-la administradora.");
    const { error } = await admin.from("profiles").update({ role }).eq("id", body.data.id);
    if (error) return jsonError(500, "Falha ao atualizar o papel.");
    await supabase.from("admin_audit_log").insert({ actor_id: user.id, action: "user.role", target: body.data.id, before: { role: target.role }, after: { role } });
    return NextResponse.json({ ok: true });
  }

  if (target.role === "admin") return jsonError(403, "Contas administrativas não podem ser bloqueadas por aqui. Remova o papel de administrador antes.");
  const { error } = await admin.from("profiles").update({ status: body.data.status }).eq("id", body.data.id);
  if (error) return jsonError(500, "Falha ao atualizar.");
  await supabase.from("admin_audit_log").insert({ actor_id: user.id, action: "user.status", target: body.data.id, before: { status: target.status }, after: { status: body.data.status } });
  return NextResponse.json({ ok: true });
}
