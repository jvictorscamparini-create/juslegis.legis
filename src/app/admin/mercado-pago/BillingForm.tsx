"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useToast } from "@/components/Toast";
import { SaveSettingButton, Section, ToggleRow, type CheckInfo } from "@/components/admin/kit";
import { PROD_CONFIRM_PHRASE } from "@/lib/billing-env";
import type { Settings } from "@/lib/settings";

type Props = { initial: Settings["billing"]; envOn: boolean; serverForcesProd: boolean; prodCheck: CheckInfo };

/** Ambiente do Mercado Pago (teste ou produção) e liberação de cobranças, tudo pelo painel. */
export default function BillingForm({ initial, envOn, serverForcesProd, prodCheck }: Props) {
  const [v, setV] = useState(initial);
  const env = serverForcesProd ? "prod" : initial.environment;
  return (
    <>
      <EnvironmentSection current={env} locked={serverForcesProd} billing={initial} prodCheck={prodCheck} />
      <Section
        title="Cobranças"
        desc={`Com as cobranças desligadas, nenhum checkout é criado e nada é enviado ao Mercado Pago. Ambiente em uso: ${env === "prod" ? "produção (dinheiro de verdade)" : "teste (sandbox)"}.`}
        tag="Servidor"
      >
        <ToggleRow
          label="Permitir novas assinaturas (checkout)"
          hint={
            envOn
              ? "A variável BILLING_ENABLED=true do servidor já libera as cobranças, mesmo com esta opção desligada."
              : env === "prod"
                ? "Em produção, ligar isto permite que clientes paguem de verdade."
                : "Ligue só depois de testar o fluxo completo com as credenciais de teste."
          }
          on={v.enabled}
          onClick={() => setV({ ...v, enabled: !v.enabled })}
        />
        <div><SaveSettingButton settingKey="billing" value={{ ...initial, enabled: v.enabled }} what="a liberação de cobranças" /></div>
      </Section>
    </>
  );
}

function EnvironmentSection({ current, locked, billing, prodCheck }: { current: "test" | "prod"; locked: boolean; billing: Settings["billing"]; prodCheck: CheckInfo }) {
  const say = useToast();
  const router = useRouter();
  const [target, setTarget] = useState<"test" | "prod" | null>(null);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changedAt = billing.environment_changed_at
    ? new Date(billing.environment_changed_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })
    : null;

  async function save() {
    if (!target) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/admin/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: "billing", value: { ...billing, environment: target }, confirm }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : { error: "Sem conexão com o servidor." };
    setBusy(false);
    if (!res?.ok) {
      setError([data.error, ...(data.issues ?? [])].filter(Boolean).join(" "));
      setTarget(null);
      return;
    }
    setTarget(null);
    setConfirm("");
    say(target === "prod" ? "Ambiente trocado para produção. As cobranças continuam desligadas." : "Ambiente trocado para teste. As cobranças foram desligadas.");
    router.refresh();
  }

  const prodReady = !!prodCheck?.ok;
  return (
    <Section
      title="Ambiente em uso"
      desc="Teste usa as credenciais de sandbox e não mexe com dinheiro. Produção usa a sua conta real: só troque depois de testar o fluxo completo em teste."
      tag={current === "prod" ? "PRODUÇÃO" : "TESTE"}
    >
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        {(["test", "prod"] as const).map((e) => (
          <button
            key={e}
            className={current === e ? "btn btn-dark" : "btn-ghost"}
            disabled={locked || current === e}
            onClick={() => { setTarget(e); setConfirm(""); setError(null); }}
            style={{ fontSize: 13, padding: "9px 16px", borderRadius: 9 }}
          >
            {e === "test" ? "Teste" : "Produção"}
          </button>
        ))}
        <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
          {locked ? "A variável do servidor está forçando produção." : changedAt ? `Última troca: ${changedAt}` : "Ainda não trocado."}
        </span>
      </div>
      <div style={{ fontSize: 12.5, color: "var(--muted)", lineHeight: 1.5 }}>
        Trocar de ambiente desliga as cobranças. Depois você liga de novo em Cobranças, quando quiser.
      </div>
      {error && <span style={{ fontSize: 12.5, color: "var(--red)" }}>{error}</span>}
      {target && (
        <div className="modal-wrap">
          <div className="modal-bg" onClick={() => !busy && setTarget(null)} />
          <div className="modal" role="dialog" aria-modal="true">
            <h2 className="serif" style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>
              {target === "prod" ? "Usar produção (dinheiro de verdade)" : "Voltar para teste"}
            </h2>
            {target === "prod" ? (
              <>
                <p style={{ margin: 0, fontSize: 13.5, color: "var(--muted-2)", lineHeight: 1.55 }}>
                  O site passa a usar a sua conta real do Mercado Pago. As cobranças continuam desligadas até você ligar em Cobranças.
                  Assinaturas de teste deixam de liberar acesso.
                </p>
                {!prodReady && (
                  <p style={{ margin: 0, fontSize: 13, color: "var(--red)" }}>
                    Teste a conexão de produção abaixo antes de trocar (precisa ter dado certo nas últimas 24 horas).
                  </p>
                )}
                <label style={{ fontSize: 13 }}>
                  Para confirmar, digite <b>{PROD_CONFIRM_PHRASE}</b>
                  <input className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} style={{ marginTop: 6, width: "100%" }} />
                </label>
              </>
            ) : (
              <p style={{ margin: 0, fontSize: 13.5, color: "var(--muted-2)", lineHeight: 1.55 }}>
                O site volta a usar as credenciais de teste e as cobranças são desligadas. Assinaturas de produção deixam de liberar acesso enquanto o ambiente for teste.
              </p>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 6 }}>
              <button className="btn-ghost" onClick={() => setTarget(null)} disabled={busy}>Cancelar</button>
              <button
                className="btn"
                onClick={save}
                disabled={busy || (target === "prod" && confirm.trim().toUpperCase() !== PROD_CONFIRM_PHRASE)}
                style={{ background: "var(--bronze)", color: "#fff" }}
              >
                {busy && <span className="spinner" style={{ borderColor: "#fff", borderTopColor: "transparent" }} />}
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}
    </Section>
  );
}
