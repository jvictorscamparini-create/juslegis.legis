import { NextResponse } from "next/server";
import { z } from "zod";
import { apiRequireAdmin, jsonError } from "@/lib/auth";
import { testConnection } from "@/lib/connection-tests";
import { connectionSecret, loadConnections, recordConnectionCheck } from "@/lib/connections-store";

/** Teste real de uma conexão cadastrada: o servidor chama o endereço e guarda o resultado. */
export async function POST(request: Request) {
  const auth = await apiRequireAdmin();
  if (!auth.ok) return auth.response;
  const body = z.object({ id: z.string().max(64) }).safeParse(await request.json().catch(() => null));
  if (!body.success) return jsonError(400, "Conexão inválida.");
  const c = (await loadConnections(true)).find((x) => x.id === body.data.id);
  if (!c) return jsonError(404, "Conexão não encontrada.");
  const result = await testConnection(c, connectionSecret(c));
  await recordConnectionCheck(c.id, result, auth.ctx.user.id);
  return NextResponse.json({ ...result, checkedAt: new Date().toISOString() });
}
