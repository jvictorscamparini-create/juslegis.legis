import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, mergeSettings, parseSetting } from "@/lib/settings";

describe("configurações do site pelo painel", () => {
  it("endereço público: só https e sem caminho", () => {
    expect(parseSetting("general", { site_url: "https://juslegis.juslegislegis.workers.dev", support_email: "" }).success).toBe(true);
    expect(parseSetting("general", { site_url: "", support_email: "a@b.com.br" }).success).toBe(true);
    expect(parseSetting("general", { site_url: "http://juslegis.com.br", support_email: "" }).success).toBe(false);
    expect(parseSetting("general", { site_url: "https://juslegis.com.br/app", support_email: "" }).success).toBe(false);
    expect(parseSetting("general", { site_url: "", support_email: "sem-arroba" }).success).toBe(false);
  });

  it("cor de destaque no formato #RRGGBB", () => {
    expect(parseSetting("appearance", { accent: "#3e5c8f" }).success).toBe(true);
    expect(parseSetting("appearance", { accent: "azul" }).success).toBe(false);
  });

  it("sem linha salva, valem os padrões: cadastros abertos e sem manutenção", () => {
    const s = mergeSettings([]);
    expect(s.security).toEqual(DEFAULT_SETTINGS.security);
    expect(s.security.signup_open).toBe(true);
    expect(s.security.maintenance).toBe(false);
    expect(s.appearance.accent).toBe("#b9965b");
  });
});
