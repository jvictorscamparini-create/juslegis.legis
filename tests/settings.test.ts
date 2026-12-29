import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, mergeSettings, parseSetting } from "@/lib/settings";

describe("settings", () => {
  it("usa padrões sem linhas e ignora linhas inválidas", () => {
    expect(mergeSettings([])).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings([{ key: "trial", value: { days: "x" } }]).trial).toEqual(DEFAULT_SETTINGS.trial);
    expect(DEFAULT_SETTINGS.plan.price_brl).toBe(44.9);
    expect(DEFAULT_SETTINGS.plan.available).toBe(false);
  });
  it("aplica valores válidos", () => {
    expect(mergeSettings([{ key: "trial", value: { ...DEFAULT_SETTINGS.trial, days: 14 } }]).trial.days).toBe(14);
  });
  it("valida limites", () => {
    expect(parseSetting("ai_model", { ...DEFAULT_SETTINGS.ai_model, temperature: 5 }).success).toBe(false);
    expect(parseSetting("ai_model", { ...DEFAULT_SETTINGS.ai_model, provider: "gemini" }).success).toBe(false);
    expect(parseSetting("plan", { ...DEFAULT_SETTINGS.plan, price_brl: -1 }).success).toBe(false);
  });
});

describe("nome do site e dados da empresa", () => {
  it("usa JusLegis enquanto o painel não tiver outro nome", async () => {
    const { mergeSettings } = await import("@/lib/settings");
    const s = mergeSettings([{ key: "general", value: { site_url: "https://x.workers.dev", support_email: "" } }]);
    expect(s.general.site_name).toBe("JusLegis");
    expect(s.general.company_cnpj).toBe("");
    expect(s.billing.provider).toBe("mercadopago");
  });

  it("confere e formata o CNPJ", async () => {
    const { isValidCnpj, parseSetting } = await import("@/lib/settings");
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11222333000180")).toBe(false);
    expect(isValidCnpj("00000000000000")).toBe(false);
    const ok = parseSetting("general", { site_name: "Pleito", site_url: "", support_email: "", company_cnpj: "11222333000181" });
    expect(ok.success && ok.data.company_cnpj).toBe("11.222.333/0001-81");
    expect(parseSetting("general", { site_name: "Pleito", site_url: "", support_email: "", company_cnpj: "123" }).success).toBe(false);
    expect(parseSetting("general", { site_name: "P", site_url: "", support_email: "" }).success).toBe(false);
  });
});
