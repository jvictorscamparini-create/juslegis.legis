import { SaveSettingButton, Section } from "@/components/admin/kit";
import type { Settings } from "@/lib/settings";

type Props = { billing: Settings["billing"]; mpConnected: boolean };

/** Escolha do banco que recebe as assinaturas. Só aparece como opção o banco que já está ligado ao site. */
export default function BankSection({ billing, mpConnected }: Props) {
  const usingMp = billing.provider === "mercadopago";
  return (
    <Section title="Banco das assinaturas" desc="Escolha onde o dinheiro das assinaturas cai. Trocar de banco desliga as cobranças até você ligar de novo.">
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
            <span className="tag tag-outline">Em preparação</span>
          </div>
          <div style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.5 }}>
            Pix Automático pela API do Inter Empresas. Para ligar, falta:
          </div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
            <li>Criar uma integração no internet banking do Inter, no menu Integrar, com as permissões de Pix Automático.</li>
            <li>Baixar o certificado e a chave da integração, e anotar o Client ID e o Client Secret.</li>
            <li>Ter o CNPJ com pelo menos 6 meses de atividade, regra do Banco Central para o Pix Automático.</li>
            <li>Instalar o certificado no servidor, uma vez só. Esse passo é feito com você, sem mandar o arquivo por mensagem.</li>
          </ul>
        </div>
      </div>
    </Section>
  );
}
