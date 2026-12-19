"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmModal } from "@/components/admin/kit";
import { useToast } from "@/components/Toast";

export default function RoleButton({ id, email, role }: { id: string; email: string; role: string }) {
  const router = useRouter();
  const say = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const next = role === "admin" ? "user" : "admin";
  async function change() {
    setBusy(true);
    const res = await fetch("/api/admin/users", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, role: next }) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    setOpen(false);
    if (!res?.ok) return say(data.error ?? "Não foi possível alterar o papel.");
    say(next === "admin" ? `${email} agora é administrador.` : `${email} voltou a ser usuário.`);
    router.refresh();
  }
  return (
    <>
      <button className="btn-link" onClick={() => setOpen(true)} disabled={busy}>
        {role === "admin" ? "Remover administrador" : "Tornar administrador"}
      </button>
      {open && (
        <ConfirmModal
          busy={busy}
          message={
            next === "admin"
              ? `${email} vai ter acesso total a este painel, inclusive às chaves, ao Mercado Pago e às contas de outros usuários.`
              : `${email} perde o acesso a este painel e continua usando o workspace como usuário.`
          }
          onCancel={() => setOpen(false)}
          onConfirm={change}
        />
      )}
    </>
  );
}
