import { lighten, siteSettings } from "@/lib/site-config";

// Cor de destaque escolhida em Aparência, aplicada a todo o site por cima das cores padrão.
export const dynamic = "force-dynamic";

export async function GET() {
  const { appearance } = await siteSettings();
  const accent = /^#[0-9a-fA-F]{6}$/.test(appearance.accent) ? appearance.accent.toLowerCase() : "#b9965b";
  const css = accent === "#b9965b" ? "" : `:root{--gold:${accent};--gold-hover:${lighten(accent)};}`;
  return new Response(css, { headers: { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "public, max-age=30" } });
}
