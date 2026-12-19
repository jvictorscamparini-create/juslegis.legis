import LegalPage, { COMPANY } from "@/components/legal/LegalPage";
import { siteSettings } from "@/lib/site-config";

export const dynamic = "force-dynamic";
export const metadata = { title: "Política de privacidade — JusLegis" };

export default async function PrivacyPage() {
  const { general } = await siteSettings();
  const contact = general.support_email || "[e-mail de suporte]";
  return (
    <LegalPage title="Política de privacidade" updated="19/12/2026" draft>
      <p>Esta política explica como {COMPANY.name}, CNPJ {COMPANY.cnpj}, trata os dados pessoais de quem usa o JusLegis, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018).</p>
      <h2>1. Dados que coletamos</h2>
      <ul>
        <li><b>Conta:</b> e-mail e, se você entrar com o Google, nome e foto do perfil Google.</li>
        <li><b>Uso:</b> registros de acesso e consumo da plataforma (por exemplo, quantas consultas foram feitas), para segurança e controle de limites.</li>
        <li><b>Conteúdo:</b> textos e documentos que você envia para gerar petições, análises e pesquisas.</li>
        <li><b>Pagamento:</b> o pagamento é feito no Mercado Pago. Não recebemos nem guardamos o número do seu cartão; guardamos só o status da assinatura e dos pagamentos.</li>
      </ul>
      <h2>2. Para que usamos</h2>
      <ul>
        <li>Prestar o serviço que você pediu (execução de contrato).</li>
        <li>Cobrar a assinatura e emitir comprovantes (execução de contrato e obrigação legal).</li>
        <li>Proteger a plataforma contra fraudes e abusos (legítimo interesse).</li>
      </ul>
      <h2>3. Com quem compartilhamos</h2>
      <ul>
        <li><b>Fornecedores de inteligência artificial</b>, que processam o conteúdo enviado para gerar as respostas.</li>
        <li><b>Supabase</b>, que guarda o banco de dados e as contas, e <b>Cloudflare</b>, que hospeda o site.</li>
        <li><b>Mercado Pago</b>, para processar os pagamentos.</li>
        <li>Autoridades, quando a lei exigir.</li>
      </ul>
      <p>Alguns desses fornecedores podem tratar dados fora do Brasil, com as garantias previstas na LGPD.</p>
      <h2>4. Por quanto tempo guardamos</h2>
      <p>Guardamos os dados enquanto a conta existir. Depois que a conta for excluída, apagamos ou tornamos anônimos os dados, exceto os que a lei manda guardar (por exemplo, registros de pagamento e de acesso).</p>
      <h2>5. Seus direitos</h2>
      <p>Você pode pedir acesso, correção, exclusão, portabilidade dos seus dados e informações sobre o compartilhamento, além de revogar consentimentos. Para isso, escreva para {contact}.</p>
      <h2>6. Segurança</h2>
      <p>Usamos conexão segura, controle de acesso por conta e cifra das credenciais guardadas. Nenhum sistema é totalmente imune a falhas; se houver um incidente que possa trazer risco a você, avisaremos.</p>
      <h2>7. Encarregado de dados</h2>
      <p>Encarregado (DPO): [nome do encarregado], contato {contact}.</p>
      <h2>8. Mudanças</h2>
      <p>Podemos atualizar esta política. A data da última atualização fica no topo da página.</p>
    </LegalPage>
  );
}
