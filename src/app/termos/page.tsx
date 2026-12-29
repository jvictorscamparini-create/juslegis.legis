import LegalPage from "@/components/legal/LegalPage";
import { companyInfo, siteSettings } from "@/lib/site-config";

export const dynamic = "force-dynamic";
export const metadata = { title: "Termos de uso" };

export default async function TermsPage() {
  const { plan, billing } = await siteSettings();
  const bank = billing.provider === "inter" ? "Pix Automático do Banco Inter" : "Mercado Pago";
  const c = await companyInfo();
  const contact = c.email;
  const price = plan.price_brl ? plan.price_brl.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "[valor]";
  return (
    <LegalPage title="Termos de uso" updated="29/12/2026" draft brand={c.brand}>
      <p>Estes termos valem para quem usa o {c.brand}, plataforma de apoio à advocacia oferecida por {c.name}, CNPJ {c.cnpj}. Ao criar uma conta, você declara que leu e aceita estes termos.</p>
      <h2>1. O que é o {c.brand}</h2>
      <p>O {c.brand} ajuda a redigir petições, analisar documentos e pesquisar legislação e jurisprudência com o apoio de inteligência artificial. O conteúdo gerado é uma sugestão de trabalho e precisa ser conferido por um profissional habilitado antes de qualquer uso.</p>
      <h2>2. Responsabilidade profissional</h2>
      <p>O {c.brand} não presta serviço de advocacia nem dá parecer jurídico. A decisão sobre o que protocolar, enviar ou orientar a um cliente é sempre sua. A inteligência artificial pode errar, citar normas revogadas ou decisões que não existem; confira as fontes antes de usar.</p>
      <h2>3. Conta e acesso</h2>
      <ul>
        <li>Você entra com e-mail e senha ou com a sua conta Google. Guarde seus dados de acesso; o uso da conta é de sua responsabilidade.</li>
        <li>É proibido usar a plataforma para fins ilegais, para enviar conteúdo de terceiros sem autorização ou para tentar burlar limites de uso.</li>
        <li>Podemos suspender contas que descumpram estes termos.</li>
      </ul>
      <h2>4. Teste gratuito, assinatura e cancelamento</h2>
      <ul>
        <li>Contas novas podem ter um período de teste gratuito, com limites mostrados na própria plataforma.</li>
        <li>A assinatura mensal custa {price}, cobrada pelo {bank}, com renovação automática a cada mês até o cancelamento.</li>
        <li>Você pode cancelar a qualquer momento na página Assinatura. Depois do cancelamento não há novas cobranças.</li>
        <li>O direito de arrependimento de 7 dias do Código de Defesa do Consumidor, quando aplicável, é respeitado.</li>
      </ul>
      <h2>5. Seus documentos</h2>
      <p>Os documentos e textos que você envia continuam sendo seus. Eles são usados só para prestar o serviço, conforme a Política de privacidade.</p>
      <h2>6. Disponibilidade</h2>
      <p>Trabalhamos para manter o {c.brand} no ar, mas podem ocorrer interrupções para manutenção ou por falhas de fornecedores. Avisaremos quando possível.</p>
      <h2>7. Mudanças nestes termos</h2>
      <p>Podemos atualizar estes termos. Mudanças importantes serão avisadas na plataforma ou por e-mail antes de valerem.</p>
      <h2>8. Contato e foro</h2>
      <p>Dúvidas: {contact}. Fica eleito o foro do domicílio do consumidor, conforme a lei.</p>
    </LegalPage>
  );
}
