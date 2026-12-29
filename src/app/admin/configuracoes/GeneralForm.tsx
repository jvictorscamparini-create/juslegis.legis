"use client";

import { useState } from "react";
import { SaveSettingButton, Section } from "@/components/admin/kit";
import { isValidCnpj, type Settings } from "@/lib/settings";

export default function GeneralForm({ initial, serverUrl }: { initial: Settings["general"]; serverUrl: string }) {
  const [v, setV] = useState(initial);
  const cnpjBad = v.company_cnpj !== "" && !isValidCnpj(v.company_cnpj);
  const nameBad = v.site_name.trim().length < 2;
  return (
    <>
      <Section title="Nome do site" desc="Aparece no topo das telas, no título das abas, nos termos de uso e na descrição da assinatura no banco.">
        <div className="grid-auto">
          <label className="field">
            Nome
            <input className="input" maxLength={40} value={v.site_name} onChange={(e) => setV({ ...v, site_name: e.target.value })} placeholder="JusLegis" />
            <span className="hint">{nameBad ? "Use pelo menos 2 letras." : "Troque quando quiser. A mudança aparece no site em até 15 segundos."}</span>
          </label>
        </div>
      </Section>

      <Section title="Empresa" desc="Dados de quem vende o serviço. Preenchem os termos de uso e a política de privacidade. Enquanto estiverem vazios, essas páginas mostram o espaço entre colchetes.">
        <div className="grid-auto">
          <label className="field">
            Razão social
            <input className="input" maxLength={160} value={v.company_name} onChange={(e) => setV({ ...v, company_name: e.target.value })} placeholder="Nome registrado da empresa" />
          </label>
          <label className="field">
            CNPJ
            <input className="input" inputMode="numeric" maxLength={18} value={v.company_cnpj} onChange={(e) => setV({ ...v, company_cnpj: e.target.value })} placeholder="00.000.000/0000-00" />
            <span className="hint">{cnpjBad ? "Esse CNPJ não confere. Revise os números." : "Pode escrever com ou sem pontos."}</span>
          </label>
          <label className="field">
            Endereço da empresa
            <input className="input" maxLength={240} value={v.company_address} onChange={(e) => setV({ ...v, company_address: e.target.value })} placeholder="Opcional" />
          </label>
          <label className="field">
            Responsável pelos dados pessoais (LGPD)
            <input className="input" maxLength={120} value={v.dpo_name} onChange={(e) => setV({ ...v, dpo_name: e.target.value })} placeholder="Nome de quem responde pelos dados" />
            <span className="hint">A lei chama de encarregado. Pode ser você.</span>
          </label>
        </div>
      </Section>

      <Section title="Site" desc="Endereço público e contato. O endereço é usado nos avisos do banco e no retorno de quem assina.">
        <div className="grid-auto">
          <label className="field">
            Endereço público do site
            <input className="input" value={v.site_url} onChange={(e) => setV({ ...v, site_url: e.target.value.trim() })} placeholder={serverUrl} />
            <span className="hint">Comece com https:// e não coloque nada depois do domínio. Vazio = usa o endereço do servidor ({serverUrl}).</span>
          </label>
          <label className="field">
            E-mail de suporte
            <input className="input" type="email" value={v.support_email} onChange={(e) => setV({ ...v, support_email: e.target.value.trim() })} placeholder="suporte@seudominio.com.br" />
            <span className="hint">Aparece nos termos, para quem estiver com a conta bloqueada e durante a manutenção.</span>
          </label>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <SaveSettingButton settingKey="general" value={v} what="as configurações gerais do site" />
          {(cnpjBad || nameBad) && <span className="hint">Corrija os campos marcados antes de salvar.</span>}
        </div>
      </Section>
    </>
  );
}
