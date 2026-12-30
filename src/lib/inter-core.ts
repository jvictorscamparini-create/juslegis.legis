import type { MpEnvironment } from "@/lib/env";

// Partes do Inter sem acesso à rede: endereços, escopos, regras de status e de datas. Testadas em tests/inter.test.ts.

export const INTER_BASE: Record<MpEnvironment, string> = {
  prod: "https://cdpj.partners.bancointer.com.br",
  test: "https://cdpj-sandbox.partners.uatinter.co",
};

/** Permissões que a integração precisa ter no internet banking do Inter. */
export const INTER_SCOPES = [
  "cob.write",
  "cob.read",
  "rec.write",
  "rec.read",
  "cobr.write",
  "cobr.read",
  "payloadlocationrec.write",
  "webhookrec.write",
  "webhookcobr.write",
] as const;

/** Nome do certificado instalado no servidor (mtls_certificates no wrangler.jsonc). */
export function interCertBinding(env: MpEnvironment) {
  return env === "prod" ? "INTER_CERT" : "INTER_CERT_SANDBOX";
}

export type InterResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

export type InterRec = {
  idRec: string;
  status: string;
  calendario?: { dataInicial?: string; periodicidade?: string };
  valor?: { valorRec?: string };
  dadosQR?: { jornada?: string; pixCopiaECola?: string };
};

export type InterCobr = {
  idRec: string;
  txid: string;
  status: string;
  calendario?: { dataDeVencimento?: string };
  valor?: { original?: string };
};

/** Status da recorrência do Inter no formato das assinaturas do site. */
export function recToSubscriptionStatus(status: string): "pending" | "authorized" | "cancelled" {
  if (status === "APROVADA") return "authorized";
  if (status === "CRIADA") return "pending";
  return "cancelled"; // REJEITADA, EXPIRADA, CANCELADA
}

/** Status de uma cobrança (imediata ou recorrente) do Inter no formato dos pagamentos do site. */
export function interChargeToPaymentStatus(status: string): "approved" | "pending" | "rejected" | "cancelled" {
  if (status === "CONCLUIDA") return "approved";
  if (status === "CRIADA" || status === "ATIVA") return "pending";
  if (status === "REJEITADA" || status === "EXPIRADA") return "rejected";
  if (status.startsWith("REMOVIDA") || status === "CANCELADA") return "cancelled";
  return "pending";
}

/** Confere os dígitos de um CPF (aceita com ou sem pontuação) e devolve só os números, ou null. */
export function normalizeCpf(value: string): string | null {
  const d = value.replace(/\D/g, "");
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return null;
  const digit = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return digit(9) === Number(d[9]) && digit(10) === Number(d[10]) ? d : null;
}

/** Soma meses a uma data AAAA-MM-DD, segurando o fim do mês (31/01 + 1 mês = 28 ou 29/02). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return target.toISOString().slice(0, 10);
}

/** Data de hoje em Brasília, no formato AAAA-MM-DD. */
export function todayInBrazil(now = new Date()): string {
  return new Date(now.getTime() - 3 * 3600_000).toISOString().slice(0, 10);
}

/**
 * A cobrança recorrente precisa chegar ao banco do pagador entre 2 e 10 dias antes do vencimento (regra do Pix
 * Automático). O ciclo diário cria a cobrança quando faltam de 3 a 9 dias, com folga dos dois lados.
 */
export function isInChargeWindow(dueDate: string, today: string): boolean {
  const days = Math.round((Date.parse(dueDate) - Date.parse(today)) / 86_400_000);
  return days >= 3 && days <= 9;
}

/** Soma dias a uma data AAAA-MM-DD. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Dias entre hoje e o vencimento (negativo quando já venceu). */
export function daysUntil(dueDate: string, today: string): number {
  return Math.round((Date.parse(dueDate) - Date.parse(today)) / 86_400_000);
}

type SubStatus = "pending" | "authorized" | "paused" | "cancelled";

/**
 * Novo status de uma assinatura a partir da recorrência e do primeiro Pix.
 * firstPaid null quer dizer que a consulta falhou: nesse caso nada muda.
 * Cancelada continua cancelada, e pausada só volta com uma mensalidade paga.
 */
export function nextSubscriptionStatus(current: string, recStatus: string, firstPaid: boolean | null): SubStatus | null {
  const rec = recToSubscriptionStatus(recStatus);
  if (rec === "cancelled") return "cancelled";
  if (current === "cancelled") return "cancelled";
  if (current === "paused") return "paused";
  if (rec === "pending") return current === "authorized" ? "authorized" : "pending";
  if (firstPaid === null) return null;
  return firstPaid ? "authorized" : current === "authorized" ? "authorized" : "pending";
}

/** Status depois de uma mensalidade paga: libera o acesso, menos para quem já cancelou. */
export function statusAfterApprovedCharge(current: string): SubStatus {
  return current === "cancelled" ? "cancelled" : "authorized";
}

/** Próxima data de cobrança depois de pagar o vencimento `due`. Repetir a chamada não avança duas vezes. */
export function nextDateAfterPayment(currentNext: string | null, due: string): string {
  const after = addMonths(due, 1);
  if (!currentNext) return after;
  return currentNext.slice(0, 10) <= due ? after : currentNext.slice(0, 10);
}
