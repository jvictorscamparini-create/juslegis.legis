import AdminShell from "@/components/admin/AdminShell";
import { requireAdmin } from "@/lib/auth";
import { brandName } from "@/lib/site-config";

export const dynamic = "force-dynamic";
export const metadata = { title: "Painel do administrador" };

// Autorização verificada no servidor a cada requisição: papel "admin" ativo em public.profiles.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  const brand = await brandName();
  return <AdminShell crumb={`${brand} Admin`} brand={brand}>{children}</AdminShell>;
}
