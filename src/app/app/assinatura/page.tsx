import { requireUser } from "@/lib/auth";
import { isBillingEnabled } from "@/lib/env";
import { loadAccess, loadAllSettings, loadPublicSettings } from "@/lib/runtime";
import { brandName } from "@/lib/site-config";
import SubscribeButton from "./SubscribeButton";
import CancelSubscriptionButton from "./CancelSubscriptionButton";

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const STATUS: Record<string, string> = { authorized: "Ativa", pending: "Aguardando pagamento", paused: "Pausada", cancelled: "Cancelada" };

export default async function SubscriptionPage() {
  const { supabase, user } = await requireUser();
  const settings = await loadPublicSettings(supabase);
  const access = await loadAccess(supabase, user.id);
  const brand = await brandName();
  const [{ data: sub }, { data: payments }] = await Promise.all([
    supabase.from("subscriptions").select("status,next_payment_date,environment,provider").eq("user_id", user.id).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("payments").select("mp_payment_id,amount,status,created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(24),
  ]);

  const all = await loadAllSettings();
  const billingOn = isBillingEnabled(all?.billing.enabled);
  const provider = all?.billing.provider ?? "mercadopago";
  const bank = provider === "inter" ? "Pix Automático do Inter" : "checkout seguro do Mercado Pago";
  const price = settings.plan.price_brl;
  const canSubscribe = billingOn && settings.plan.available && !!price && access.kind !== "subscription" && access.kind !== "admin";
  const situation =
    access.kind === "admin"
      ? "Conta de administrador: acesso liberado sem assinatura."
      : access.kind === "subscription"
      ? `Assinatura ativa${sub?.next_payment_date ? ` · próxima cobrança em ${new Date(sub.next_payment_date).toLocaleDateString("pt-BR")}` : ""}.`
      : access.kind === "trial"
        ? `Teste gratuito ativo até ${access.trialEndsAt.toLocaleDateString("pt-BR")}. Sem cartão e sem cobrança automática.`
        : `Seu teste gratuito terminou em ${access.trialEndsAt.toLocaleDateString("pt-BR")}. Assine para continuar usando os recursos de IA.`;
  const card: React.CSSProperties = { background: "#fff", borderRadius: 18, padding: 24, boxShadow: "var(--shadow-card)", display: "flex", flexDirection: "column", gap: 8 };

  return (
    <div style={{ padding: "32px 36px 40px", display: "flex", flexDirection: "column", gap: 20, maxWidth: 1280, width: "100%", margin: "0 auto" }}>
      <div>
        <h1 className="h-page">Minha assinatura</h1>
        <p className="sub">Plano, pagamentos e cancelamento da sua conta.</p>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 16, alignItems: "start" }}>
        <section style={{ ...card, gap: 14 }}>
          <div style={{ fontSize: 11, letterSpacing: ".14em", color: "var(--bronze)", fontWeight: 600 }}>PLANO {brand.toUpperCase()}</div>
          <div className="serif" style={{ fontSize: 30, fontWeight: 600, lineHeight: 1.1 }}>{brand} Essencial</div>
          <div style={{ fontSize: 14, color: "var(--muted-2)", lineHeight: 1.55 }}>
            Acesso ao Assistente IA, petições, análise de documentos, pesquisa, agenda e arquivos, conforme os recursos habilitados pelo administrador da plataforma.
          </div>
          <div style={{ fontSize: 13.5 }}>
            <b>Preço:</b> {price ? <span>{brl(price)} / mês</span> : <span style={{ color: "var(--muted)" }}>será exibido quando definido pelo administrador</span>}
          </div>
          <SubscribeButton disabled={!canSubscribe} provider={provider} />
          <div style={{ fontSize: 12, color: "var(--muted)", lineHeight: 1.5 }}>
            {!billingOn
              ? "As assinaturas ainda não estão abertas. Nenhuma cobrança será feita."
              : !settings.plan.available
                ? "O plano ainda não está disponível para novas assinaturas."
                : `O pagamento é feito pelo ${bank}. O acesso é liberado após a confirmação do pagamento.`}
          </div>
        </section>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <section style={card}>
            <h2 className="h-card">Situação</h2>
            <div style={{ fontSize: 13.5, color: "var(--muted-2)", lineHeight: 1.5 }}>{situation}</div>
            {sub && sub.status !== "authorized" && <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Última assinatura: {STATUS[sub.status] ?? sub.status}</div>}
          </section>
          <section style={card}>
            <h2 className="h-card">Histórico de pagamentos</h2>
            {payments && payments.length ? (
              payments.map((p) => (
                <div key={p.mp_payment_id} className="row" style={{ fontSize: 13 }}>
                  <span style={{ flex: 1 }}>{new Date(p.created_at).toLocaleDateString("pt-BR")}</span>
                  <span>{p.amount != null ? brl(Number(p.amount)) : "—"}</span>
                  <span className="tag">{p.status}</span>
                </div>
              ))
            ) : (
              <div className="empty" style={{ padding: 18 }}>Nenhum pagamento registrado.</div>
            )}
          </section>
          <section style={{ ...card, gap: 10 }}>
            <h2 className="h-card">Cancelamento</h2>
            <div style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.5 }}>
              {access.kind === "subscription"
                ? `Você pode cancelar quando quiser. O cancelamento é confirmado no ${sub?.provider === "inter" ? "Inter" : "Mercado Pago"} e não há novas cobranças depois dele.`
                : "Disponível quando houver uma assinatura ativa."}
            </div>
            <CancelSubscriptionButton available={sub?.status === "authorized"} isTest={sub?.environment !== "prod"} bank={sub?.provider === "inter" ? "Inter" : "Mercado Pago"} />
          </section>
        </div>
      </div>
    </div>
  );
}
