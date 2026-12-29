import "server-only";
import { isAdminProfile, type AdminAuthorizationProfile } from "@/lib/authorization";
import { resolveMpEnvironment, siteUrl, type MpEnvironment } from "@/lib/env";
import { loadAllSettings } from "@/lib/runtime";
import { DEFAULT_SETTINGS, DEFAULT_SITE_NAME, type Settings } from "@/lib/settings";

// Configurações do site lidas com cache curto: endereço público, cor, manutenção e cadastros.

let cache: { at: number; value: Settings } | null = null;

export async function siteSettings(): Promise<Settings> {
  if (cache && Date.now() - cache.at < 15_000) return cache.value;
  const value = (await loadAllSettings()) ?? DEFAULT_SETTINGS;
  cache = { at: Date.now(), value };
  return value;
}

/** Nome do produto, definido em Configurações gerais. */
export async function brandName(): Promise<string> {
  const s = await siteSettings();
  return s.general.site_name || DEFAULT_SITE_NAME;
}

/** Dados da empresa para os textos legais, com marcadores visíveis onde ainda falta preencher. */
export async function companyInfo() {
  const { general } = await siteSettings();
  return {
    brand: general.site_name || DEFAULT_SITE_NAME,
    name: general.company_name || "[razão social da empresa]",
    cnpj: general.company_cnpj || "[CNPJ]",
    address: general.company_address || "[endereço]",
    dpo: general.dpo_name || "[nome do encarregado]",
    email: general.support_email || "[e-mail de suporte]",
    complete: !!(general.company_name && general.company_cnpj && general.dpo_name && general.support_email),
  };
}

/** Endereço público do site: o do painel (Configurações gerais) ou, se vazio, o do servidor. */
export async function publicSiteUrl(): Promise<string> {
  const s = await siteSettings();
  return (s.general.site_url || siteUrl()).replace(/\/+$/, "");
}

export type GateReason = "manutencao" | "cadastros";

/** Diz se a conta pode entrar no workspace agora. Administradores sempre entram. */
export async function workspaceGate(profile: (AdminAuthorizationProfile & { created_at?: string | null }) | null): Promise<GateReason | null> {
  if (isAdminProfile(profile)) return null;
  const { security } = await siteSettings();
  if (security.maintenance) return "manutencao";
  if (!security.signup_open && security.signup_closed_at && profile?.created_at) {
    if (new Date(profile.created_at).getTime() > new Date(security.signup_closed_at).getTime()) return "cadastros";
  }
  return null;
}

/** Cor clara de passar o mouse, derivada da cor de destaque. */
export function lighten(hex: string, amount = 0.22) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => {
    const c = (n >> shift) & 255;
    return Math.round(c + (255 - c) * amount);
  };
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("")}`;
}

/** Ambiente do Mercado Pago em uso (painel, ou produção forçada pela variável do servidor). */
export async function activeMpEnvironment(): Promise<MpEnvironment> {
  const { billing } = await siteSettings();
  return resolveMpEnvironment(billing.environment);
}
