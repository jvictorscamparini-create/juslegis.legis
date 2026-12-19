"use client";

import { useState } from "react";
import { SaveSettingButton, Section, ToggleRow } from "@/components/admin/kit";
import type { Settings } from "@/lib/settings";

export default function SecurityForm({ initial }: { initial: Settings["security"] }) {
  const [v, setV] = useState(initial);
  return (
    <Section title="Acesso ao workspace" desc="Administradores sempre entram. As regras valem para as próximas páginas que cada pessoa abrir, em até 15 segundos.">
      <ToggleRow
        label="Modo manutenção"
        hint="Fecha o workspace para quem não é administrador e mostra a mensagem abaixo."
        on={v.maintenance}
        onClick={() => setV({ ...v, maintenance: !v.maintenance })}
      />
      <label className="field">
        Mensagem da manutenção
        <textarea className="input" rows={2} maxLength={300} value={v.maintenance_message} onChange={(e) => setV({ ...v, maintenance_message: e.target.value })} placeholder="Estamos fazendo melhorias no JusLegis. Volte em alguns minutos." style={{ height: "auto", paddingTop: 8 }} />
      </label>
      <ToggleRow
        label="Aceitar novos cadastros"
        hint={
          v.signup_open
            ? "Qualquer pessoa pode criar conta e começar o teste gratuito."
            : `Contas criadas depois do fechamento ficam sem acesso${initial.signup_closed_at && !initial.signup_open ? ` (fechado em ${new Date(initial.signup_closed_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })})` : ""}. Quem já tinha conta continua entrando.`
        }
        on={v.signup_open}
        onClick={() => setV({ ...v, signup_open: !v.signup_open })}
      />
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <SaveSettingButton settingKey="security" value={v} what="as regras de acesso ao workspace" />
      </div>
    </Section>
  );
}
