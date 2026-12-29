import Link from "next/link";
import { Icon } from "@/components/icons";
import { siteSettings } from "@/lib/site-config";

export const dynamic = "force-dynamic";
export const metadata = { title: "Em manutenção" };

export default async function Maintenance() {
  const { security, general } = await siteSettings();
  const message = security.maintenance_message || `Estamos fazendo melhorias no ${general.site_name}. Volte em alguns minutos.`;
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div style={{ width: 440, maxWidth: "100%", background: "#fff", borderRadius: 20, padding: 36, boxShadow: "0 1px 3px rgba(23,25,28,.08)", display: "flex", flexDirection: "column", gap: 16, alignItems: "center", textAlign: "center" }}>
        <div style={{ width: 56, height: 56, borderRadius: "50%", background: "var(--ink)", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Icon name="cog" size={26} color="#B9965B" />
        </div>
        <h1 className="serif" style={{ margin: 0, fontSize: 34, fontWeight: 600 }}>
          {security.maintenance ? "Em manutenção" : "Tudo certo"}
        </h1>
        <p style={{ margin: 0, fontSize: 14, color: "var(--muted)", lineHeight: 1.6 }}>
          {security.maintenance ? message : `O ${general.site_name} já voltou a funcionar.`}
          {security.maintenance && general.support_email ? ` Contato: ${general.support_email}.` : ""}
        </p>
        {!security.maintenance && (
          <Link href="/app" className="btn btn-dark" style={{ padding: "12px 22px", fontSize: 14 }}>
            Ir para meu workspace
          </Link>
        )}
      </div>
    </div>
  );
}
