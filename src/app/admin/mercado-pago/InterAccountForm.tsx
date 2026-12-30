"use client";

import { useState } from "react";
import { SaveSettingButton } from "@/components/admin/kit";
import { useToast } from "@/components/Toast";
import type { Settings } from "@/lib/settings";

/** Chave Pix, agência e conta do Inter, e o botão que cadastra no Inter o endereço dos avisos. */
export default function InterAccountForm({ initial, webhookUrl }: { initial: Settings["inter"]; webhookUrl: string }) {
  const say = useToast();
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  async function registerWebhook() {
    setBusy(true);
    setResult(null);
    const res = await fetch("/api/admin/billing/inter-webhook", { method: "POST" }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : { error: "Sem conexão com o servidor." };
    setBusy(false);
    const msg = res?.ok ? "O Inter aceitou o endereço dos avisos." : data.error ?? "Não foi possível cadastrar.";
    setResult(msg);
    say(msg);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="grid-auto">
        <label className="field">
          Chave Pix da conta Inter
          <input className="input" maxLength={77} value={v.pix_key} onChange={(e) => setV({ ...v, pix_key: e.target.value.trim() })} placeholder="CNPJ, e-mail ou chave aleatória" />
        </label>
        <label className="field">
          Agência
          <input className="input" inputMode="numeric" maxLength={5} value={v.agencia} onChange={(e) => setV({ ...v, agencia: e.target.value.replace(/\D/g, "") })} placeholder="0001" />
        </label>
        <label className="field">
          Conta com dígito
          <input className="input" inputMode="numeric" maxLength={13} value={v.conta} onChange={(e) => setV({ ...v, conta: e.target.value.replace(/\D/g, "") })} placeholder="Só números" />
          <span className="hint">Sem traço. Exemplo: conta 12345-6 vira 123456.</span>
        </label>
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <SaveSettingButton settingKey="inter" value={v} what="os dados da conta Inter" label="Salvar dados da conta" />
        <button className="btn btn-outline" onClick={registerWebhook} disabled={busy} style={{ fontSize: 12.5, padding: "8px 14px", borderRadius: 9 }}>
          {busy && <span className="spinner" />}
          Cadastrar avisos no Inter
        </button>
      </div>
      <span className="hint">Os avisos chegam em {webhookUrl}. Mesmo sem eles, o site confere o Inter uma vez por dia.</span>
      {result && <span className="hint">{result}</span>}
    </div>
  );
}
