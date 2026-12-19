import { ReadOnlyField, Section } from "@/components/admin/kit";
import { loadSettingsFor } from "@/lib/admin-data";
import { requireAdmin } from "@/lib/auth";
import { isBillingEnabled, resolveMpEnvironment, siteUrl } from "@/lib/env";
import GeneralForm from "./GeneralForm";

export default async function GeneralSettingsPage() {
  const { supabase } = await requireAdmin();
  const s = await loadSettingsFor(supabase);
  const current = (s.general.site_url || siteUrl()).replace(/\/+$/, "");
  return (
    <>
      <div>
        <h1 className="h-page">Configurações gerais</h1>
        <p className="sub">Dados básicos do site. Cada alteração fica registrada nos Logs.</p>
      </div>
      <GeneralForm initial={s.general} serverUrl={siteUrl()} />
      <Section title="Situação atual" desc="Só leitura. Mostra como o site está funcionando agora.">
        <div className="grid-auto">
          <ReadOnlyField label="Endereço em uso" value={current} />
          <ReadOnlyField label="Endereço dos avisos do Mercado Pago" value={`${current}/api/webhooks/mercadopago`} />
          <ReadOnlyField label="Ambiente do Mercado Pago" value={resolveMpEnvironment(s.billing.environment) === "prod" ? "Produção (dinheiro de verdade)" : "Teste"} />
          <ReadOnlyField label="Cobranças" value={isBillingEnabled(s.billing.enabled) ? "Ligadas" : "Desligadas"} />
        </div>
      </Section>
    </>
  );
}
