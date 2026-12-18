"use client";

import { useState } from "react";
import { SaveSettingButton, Section, ToggleRow } from "@/components/admin/kit";
import type { Settings } from "@/lib/settings";

/** Liga ou desliga as cobranças pelo painel, sem mexer em variáveis do servidor. */
export default function BillingForm({ initial, envOn }: { initial: Settings["billing"]; envOn: boolean }) {
  const [v, setV] = useState(initial);
  return (
    <Section title="Cobranças" desc="Com as cobranças desligadas, nenhum checkout é criado e nada é enviado ao Mercado Pago. Este deploy usa só o ambiente de teste (sandbox)." tag="Servidor">
      <ToggleRow
        label="Permitir novas assinaturas (checkout)"
        hint={envOn ? "A variável BILLING_ENABLED=true do servidor já libera as cobranças, mesmo com esta opção desligada." : "Ligue só depois de testar o fluxo completo com as credenciais de teste."}
        on={v.enabled}
        onClick={() => setV({ enabled: !v.enabled })}
      />
      <div><SaveSettingButton settingKey="billing" value={v} what="a liberação de cobranças" /></div>
    </Section>
  );
}
