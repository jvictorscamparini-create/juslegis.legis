import { SaveSettingButton, SecretEditor, Section, TestButton, type CheckInfo } from "@/components/admin/kit";
import { resolveMpEnvironment } from "@/lib/env";
import { interMissing, INTER_SCOPES } from "@/lib/inter";
import { canStoreSecrets, secretStatuses, storageProblems } from "@/lib/secrets";
import type { Settings } from "@/lib/settings";
import InterAccountForm from "./InterAccountForm";

type Props = {
  settings: Settings;
  mpConnected: boolean;
  checks: Record<string, CheckInfo | undefined>;
  siteUrl: string;
};

/** Escolha do banco que recebe as assinaturas e preparação do Banco Inter. */
export default async function BankSection({ settings, mpConnected, checks, siteUrl }: Props) {
  const billing = settings.billing;
  const env = resolveMpEnvironment(billing.environment);
  const usingMp = billing.provider === "mercadopago";
  const usingInter = billing.provider === "inter";
  const interCheckKey = env === "prod" ? "inter_prod" : "inter_test";
  const interCheck = checks[interCheckKey] ?? null;
  const missing = await interMissing(env, settings.inter, interCheck ? { ok: interCheck.ok, at: interCheck.at } : null);
  const st = await secretStatuses();
  const canStore = canStoreSecrets();
  const envLabel = env === "prod" ? "produção" : "teste";

  return (
    <>
      <Section title="Banco das assinaturas" desc={`Escolha onde o dinheiro das assinaturas cai. Trocar de banco desliga as cobranças até você ligar de novo. Ambiente em uso: ${envLabel}.`}>
        <div className="grid-auto" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))" }}>
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <strong>Mercado Pago</strong>
              <span className={`tag ${usingMp ? "tag-ok" : "tag-outline"}`}>{usingMp ? "Em uso" : "Pronto"}</span>
            </div>
            <div style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.5 }}>
              Assinatura mensal com cartão, renovada sozinha. {mpConnected ? "A conta respondeu no último teste." : "Teste a conexão na aba Ambiente."}
            </div>
            {!usingMp && (
              <div>
                <SaveSettingButton settingKey="billing" value={{ ...billing, provider: "mercadopago" }} what="o banco das assinaturas para o Mercado Pago" label="Usar o Mercado Pago" />
              </div>
            )}
          </div>
          <div className="card" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <strong>Banco Inter</strong>
              <span className={`tag ${usingInter || !missing.length ? "tag-ok" : "tag-outline"}`}>{usingInter ? "Em uso" : missing.length ? "Falta configurar" : "Pronto"}</span>
            </div>
            <div style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.5 }}>
              Pix Automático: o assinante paga o primeiro mês por Pix e, no mesmo passo, autoriza os débitos dos próximos meses no app do banco dele. O Pix Automático pede o CPF e o nome de quem paga.
            </div>
            {missing.length > 0 ? (
              <>
                <div style={{ fontSize: 13, fontWeight: 600 }}>Falta para o Inter ({envLabel}):</div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
                  {missing.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </>
            ) : (
              !usingInter && (
                <div>
                  <SaveSettingButton settingKey="billing" value={{ ...billing, provider: "inter" }} what="o banco das assinaturas para o Banco Inter" label="Usar o Inter" />
                </div>
              )
            )}
          </div>
        </div>
      </Section>

      <Section title="Banco Inter: integração" desc="Feita no internet banking do Inter Empresas, menu Integrar. Cada ambiente (teste e produção) tem a sua integração e o seu certificado.">
        <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
          <li>No Inter Empresas, crie uma integração em Integrar, marcando as permissões de Pix e Pix Automático: {INTER_SCOPES.join(", ")}.</li>
          <li>Baixe a chave e o certificado (arquivos .key e .crt) e copie o Client ID e o Client Secret.</li>
          <li>Cole o Client ID e o Client Secret abaixo. Eles ficam cifrados e nunca aparecem de novo.</li>
          <li>Instale o certificado no servidor, uma vez por ambiente. Ele não vai pelo painel nem por mensagem.</li>
          <li>Preencha a chave Pix, a agência e a conta, teste a conexão e cadastre os avisos.</li>
        </ol>
        <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Pela regra do Banco Central, o Pix Automático só é liberado para CNPJ com pelo menos 6 meses de atividade. Com as cobranças desligadas, o site não cria as mensalidades do Inter.</div>
      </Section>

      <SecretEditor
        canStore={canStore}
        missing={canStore ? [] : storageProblems()}
        rows={[
          { label: "Client ID (teste)", kind: "Secreta · teste", ...st.INTER_CLIENT_ID_TEST },
          { label: "Client Secret (teste)", kind: "Secreta · teste", ...st.INTER_CLIENT_SECRET_TEST },
          { label: "Client ID (produção)", kind: "Secreta · produção", ...st.INTER_CLIENT_ID_PROD },
          { label: "Client Secret (produção)", kind: "Secreta · produção", hint: "Só é usado quando o ambiente de produção estiver em uso.", ...st.INTER_CLIENT_SECRET_PROD },
        ]}
      />

      <Section title="Banco Inter: conta e teste" desc="Dados da conta que recebe. O teste só pede acesso ao Inter e lista recorrências; não cria cobrança.">
        <InterAccountForm initial={settings.inter} webhookUrl={`${siteUrl}/api/webhooks/inter`} />
        <TestButton service={interCheckKey} label={`Testar conexão com o Inter (${envLabel})`} initial={interCheck} />
      </Section>
    </>
  );
}
