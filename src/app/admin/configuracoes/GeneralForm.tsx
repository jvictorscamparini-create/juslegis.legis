"use client";

import { useState } from "react";
import { SaveSettingButton, Section } from "@/components/admin/kit";
import type { Settings } from "@/lib/settings";

export default function GeneralForm({ initial, serverUrl }: { initial: Settings["general"]; serverUrl: string }) {
  const [v, setV] = useState(initial);
  return (
    <Section title="Site" desc="Endereço público e contato. O endereço é usado nos avisos do Mercado Pago e no retorno de quem assina.">
      <div className="grid-auto">
        <label className="field">
          Endereço público do site
          <input className="input" value={v.site_url} onChange={(e) => setV({ ...v, site_url: e.target.value.trim() })} placeholder={serverUrl} />
          <span className="hint">Comece com https:// e não coloque nada depois do domínio. Vazio = usa o endereço do servidor ({serverUrl}).</span>
        </label>
        <label className="field">
          E-mail de suporte
          <input className="input" type="email" value={v.support_email} onChange={(e) => setV({ ...v, support_email: e.target.value.trim() })} placeholder="suporte@seudominio.com.br" />
          <span className="hint">Aparece para quem estiver com a conta bloqueada, sem acesso ou durante a manutenção.</span>
        </label>
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <SaveSettingButton settingKey="general" value={v} what="as configurações gerais do site" />
      </div>
    </Section>
  );
}
