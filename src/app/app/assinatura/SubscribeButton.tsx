"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/Toast";

/**
 * Botão de assinar. No Mercado Pago, leva ao checkout. No Inter, pede CPF e nome (exigidos pelo Pix Automático),
 * mostra o Pix Copia e Cola e acompanha a confirmação do pagamento.
 */
export default function SubscribeButton({ disabled, provider }: { disabled: boolean; provider: "mercadopago" | "inter" }) {
  const say = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [askData, setAskData] = useState(false);
  const [cpf, setCpf] = useState("");
  const [name, setName] = useState("");
  const [pix, setPix] = useState<string | null>(null);

  useEffect(() => {
    if (!pix) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    let tries = 0;
    const tick = async () => {
      const res = await fetch("/api/billing/inter/status").catch(() => null);
      const data = res ? await res.json().catch(() => ({})) : {};
      if (stop) return;
      tries++;
      if (data.status === "none" || res?.status === 401 || tries > 150) {
        say("Não consegui confirmar o pagamento por aqui. Se você já pagou, atualize a página em alguns minutos.");
        setPix(null);
        return;
      }
      if (data.status === "authorized") {
        say("Pagamento confirmado. Sua assinatura está ativa.");
        setPix(null);
        router.refresh();
        return;
      }
      if (data.status === "cancelled") {
        say("O Pix Automático foi recusado ou expirou. Você pode tentar de novo.");
        setPix(null);
        return;
      }
      timer = setTimeout(tick, 8000);
    };
    timer = setTimeout(tick, 8000);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [pix, router, say]);

  async function subscribe() {
    if (provider === "inter" && !askData) {
      setAskData(true);
      return;
    }
    setBusy(true);
    const res = await fetch("/api/billing/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: provider === "inter" ? JSON.stringify({ cpf, name }) : undefined,
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (res?.ok && data.url) {
      window.location.href = data.url;
      return;
    }
    setBusy(false);
    if (res?.ok && data.pix) {
      setPix(data.pix);
      return;
    }
    say(data.error ?? "Não foi possível iniciar a assinatura.");
  }

  async function copy() {
    if (!pix) return;
    const copied = await (navigator.clipboard?.writeText(pix).then(() => true) ?? Promise.resolve(false)).catch(() => false);
    say(copied ? "Código Pix copiado." : "Não deu para copiar sozinho. Selecione o código e copie.");
  }

  if (pix) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ fontSize: 13.5, lineHeight: 1.55 }}>
          Copie o código abaixo e pague no app do seu banco, na opção Pix Copia e Cola. O pagamento cobre o primeiro mês e, no mesmo passo, o banco pede a sua autorização para o Pix Automático dos próximos meses.
        </div>
        <textarea className="input" readOnly value={pix} rows={4} style={{ fontSize: 12, fontFamily: "monospace" }} onFocus={(e) => e.currentTarget.select()} />
        <button className="btn btn-gold" onClick={copy} style={{ padding: "10px 18px", fontSize: 13.5, alignSelf: "flex-start" }}>
          Copiar código Pix
        </button>
        <div style={{ fontSize: 12.5, color: "var(--muted)", display: "flex", gap: 8, alignItems: "center" }}>
          <span className="spinner" /> Esperando a confirmação do Inter. Esta tela atualiza sozinha.
        </div>
      </div>
    );
  }

  const cpfDigits = cpf.replace(/\D/g, "").length;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {askData && (
        <>
          <div style={{ fontSize: 13, color: "var(--muted-2)", lineHeight: 1.5 }}>
            O Pix Automático exige o CPF e o nome de quem paga. Esses dados vão só para o Inter, para criar a autorização.
          </div>
          <label className="field">
            CPF de quem paga
            <input className="input" inputMode="numeric" maxLength={14} value={cpf} onChange={(e) => setCpf(e.target.value)} placeholder="000.000.000-00" />
          </label>
          <label className="field">
            Nome completo
            <input className="input" maxLength={140} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
        </>
      )}
      <button
        className="btn btn-gold"
        onClick={subscribe}
        disabled={disabled || busy || (askData && (cpfDigits !== 11 || name.trim().length < 3))}
        style={{ padding: "12px 20px", fontSize: 14, alignSelf: "flex-start" }}
      >
        {busy && <span className="spinner" />}
        {askData ? "Gerar Pix" : "Assinar"}
      </button>
    </div>
  );
}
