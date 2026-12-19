import { describe, expect, it } from "vitest";
import { applyBillingChange, planIdField, PROD_CONFIRM_PHRASE, webhookEnvironment } from "@/lib/billing-env";

const test = { enabled: true, environment: "test" as const, environment_changed_at: null };
const now = new Date("2026-12-19T14:00:00Z");

describe("applyBillingChange", () => {
  it("mantém o ambiente e só muda a liberação de cobranças", () => {
    const r = applyBillingChange(test, { ...test, enabled: false }, { now });
    expect(r).toEqual({ ok: true, environmentChanged: false, value: { enabled: false, environment: "test", environment_changed_at: null } });
  });

  it("recusa produção sem a frase de confirmação", () => {
    const r = applyBillingChange(test, { ...test, environment: "prod" }, { confirm: "sim", lastProdCheckOkAt: now.toISOString(), now });
    expect(r.ok).toBe(false);
  });

  it("recusa produção sem teste de conexão recente", () => {
    const old = new Date(now.getTime() - 25 * 3600_000).toISOString();
    expect(applyBillingChange(test, { ...test, environment: "prod" }, { confirm: PROD_CONFIRM_PHRASE, lastProdCheckOkAt: old, now }).ok).toBe(false);
    expect(applyBillingChange(test, { ...test, environment: "prod" }, { confirm: PROD_CONFIRM_PHRASE, lastProdCheckOkAt: null, now }).ok).toBe(false);
  });

  it("troca para produção desligando as cobranças e marcando o momento", () => {
    const r = applyBillingChange(test, { ...test, environment: "prod" }, { confirm: "produção", lastProdCheckOkAt: now.toISOString(), now });
    expect(r).toEqual({ ok: true, environmentChanged: true, value: { enabled: false, environment: "prod", environment_changed_at: now.toISOString() } });
  });

  it("volta para teste sem confirmação, também desligando as cobranças", () => {
    const prod = { enabled: true, environment: "prod" as const, environment_changed_at: "2026-12-18T00:00:00Z" };
    const r = applyBillingChange(prod, { ...prod, environment: "test" }, { now });
    expect(r).toEqual({ ok: true, environmentChanged: true, value: { enabled: false, environment: "test", environment_changed_at: now.toISOString() } });
  });
});

describe("planIdField e webhookEnvironment", () => {
  it("usa um ID de plano por ambiente", () => {
    expect(planIdField("test")).toBe("mp_plan_id");
    expect(planIdField("prod")).toBe("mp_plan_id_prod");
  });

  it("segue o live_mode do aviso e, sem ele, o ambiente em uso", () => {
    expect(webhookEnvironment({ live_mode: true }, "test")).toBe("prod");
    expect(webhookEnvironment({ live_mode: false }, "prod")).toBe("test");
    expect(webhookEnvironment({}, "prod")).toBe("prod");
  });
});
