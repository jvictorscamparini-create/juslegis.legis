import { loadSettingsFor } from "@/lib/admin-data";
import { requireAdmin } from "@/lib/auth";
import AppearanceForm from "./AppearanceForm";

export default async function AppearancePage() {
  const { supabase } = await requireAdmin();
  const s = await loadSettingsFor(supabase);
  return (
    <>
      <div>
        <h1 className="h-page">Aparência</h1>
        <p className="sub">Escolha a cor de destaque do JusLegis. Vale para o site, o workspace e este painel.</p>
      </div>
      <AppearanceForm initial={s.appearance} />
    </>
  );
}
