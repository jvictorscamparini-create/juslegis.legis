import { describe, expect, it } from "vitest";
import {
  addMonths,
  interCertBinding,
  interChargeToPaymentStatus,
  isInChargeWindow,
  normalizeCpf,
  recToSubscriptionStatus,
  todayInBrazil,
} from "@/lib/inter-core";

describe("inter-core", () => {
  it("valida CPF pelos dígitos verificadores", () => {
    expect(normalizeCpf("529.982.247-25")).toBe("52998224725");
    expect(normalizeCpf("52998224724")).toBeNull();
    expect(normalizeCpf("111.111.111-11")).toBeNull();
    expect(normalizeCpf("123")).toBeNull();
  });

  it("soma meses sem pular para o mês seguinte", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonths("2028-01-31", 1)).toBe("2028-02-29");
  });

  it("usa a data de Brasília", () => {
    expect(todayInBrazil(new Date("2026-12-30T02:30:00Z"))).toBe("2026-12-29");
    expect(todayInBrazil(new Date("2026-12-30T03:30:00Z"))).toBe("2026-12-30");
  });

  it("só cria a cobrança mensal dentro da janela do Pix Automático", () => {
    expect(isInChargeWindow("2027-01-10", "2027-01-01")).toBe(true);
    expect(isInChargeWindow("2027-01-10", "2027-01-08")).toBe(false);
    expect(isInChargeWindow("2027-01-30", "2027-01-01")).toBe(false);
  });

  it("traduz os status do Inter", () => {
    expect(recToSubscriptionStatus("APROVADA")).toBe("authorized");
    expect(recToSubscriptionStatus("CRIADA")).toBe("pending");
    expect(recToSubscriptionStatus("REJEITADA")).toBe("cancelled");
    expect(interChargeToPaymentStatus("CONCLUIDA")).toBe("approved");
    expect(interChargeToPaymentStatus("ATIVA")).toBe("pending");
    expect(interChargeToPaymentStatus("EXPIRADA")).toBe("rejected");
    expect(interChargeToPaymentStatus("CANCELADA")).toBe("cancelled");
  });

  it("escolhe o certificado do ambiente", () => {
    expect(interCertBinding("prod")).toBe("INTER_CERT");
    expect(interCertBinding("test")).toBe("INTER_CERT_SANDBOX");
  });
});

import { addDays, daysUntil, nextDateAfterPayment, nextSubscriptionStatus, statusAfterApprovedCharge } from "@/lib/inter-core";

describe("transições de assinatura do Inter", () => {
  it("não reabre assinatura cancelada nem pausada por aviso de recorrência", () => {
    expect(nextSubscriptionStatus("cancelled", "APROVADA", true)).toBe("cancelled");
    expect(nextSubscriptionStatus("paused", "APROVADA", true)).toBe("paused");
  });
  it("recorrência cancelada no banco cancela a assinatura", () => {
    expect(nextSubscriptionStatus("authorized", "CANCELADA", true)).toBe("cancelled");
  });
  it("falha ao consultar o primeiro Pix não muda nada", () => {
    expect(nextSubscriptionStatus("authorized", "APROVADA", null)).toBeNull();
    expect(nextSubscriptionStatus("pending", "APROVADA", null)).toBeNull();
  });
  it("libera só com recorrência aprovada e primeiro Pix pago", () => {
    expect(nextSubscriptionStatus("pending", "APROVADA", true)).toBe("authorized");
    expect(nextSubscriptionStatus("pending", "APROVADA", false)).toBe("pending");
    expect(nextSubscriptionStatus("pending", "CRIADA", false)).toBe("pending");
  });
  it("mensalidade paga não reativa cancelada", () => {
    expect(statusAfterApprovedCharge("cancelled")).toBe("cancelled");
    expect(statusAfterApprovedCharge("paused")).toBe("authorized");
  });
  it("avança a próxima data uma vez só", () => {
    expect(nextDateAfterPayment("2027-01-10", "2027-01-10")).toBe("2027-02-10");
    expect(nextDateAfterPayment("2027-02-10", "2027-01-10")).toBe("2027-02-10");
    expect(nextDateAfterPayment(null, "2027-01-10")).toBe("2027-02-10");
  });
  it("conta dias", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(daysUntil("2027-01-02", "2026-12-30")).toBe(3);
  });
});
