import Link from "next/link";

/** Página de texto legal (termos e privacidade), com o aviso de rascunho enquanto não houver revisão jurídica. */
export default function LegalPage({ title, updated, draft, children }: { title: string; updated: string; draft: boolean; children: React.ReactNode }) {
  return (
    <div style={{ minHeight: "100vh", background: "var(--paper)", padding: "48px 20px" }}>
      <article style={{ maxWidth: 760, margin: "0 auto", background: "#fff", borderRadius: 18, padding: "36px 32px", boxShadow: "0 1px 3px rgba(23,25,28,.08)", display: "flex", flexDirection: "column", gap: 14, fontSize: 14.5, lineHeight: 1.65 }}>
        <Link href="/login" style={{ fontSize: 13, color: "var(--muted)" }}>← JusLegis</Link>
        <h1 className="serif" style={{ margin: 0, fontSize: 36, fontWeight: 600 }}>{title}</h1>
        <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Última atualização: {updated}</div>
        {draft && (
          <div role="note" style={{ background: "#FFF6E5", border: "1px solid #E8C88A", borderRadius: 10, padding: "10px 14px", fontSize: 13 }}>
            Rascunho em revisão. Este texto ainda não passou por revisão jurídica e não substitui a orientação de um advogado.
          </div>
        )}
        <div className="legal-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>{children}</div>
        <style>{`.legal-body h2 { font-family: var(--serif, inherit); font-size: 20px; margin: 14px 0 0; } .legal-body p, .legal-body ul { margin: 0; } .legal-body ul { padding-left: 20px; }`}</style>
      </article>
    </div>
  );
}

/** Dados da empresa que o proprietário ainda precisa preencher. */
export const COMPANY = {
  name: "[razão social da empresa]",
  cnpj: "[CNPJ]",
  address: "[endereço]",
};
