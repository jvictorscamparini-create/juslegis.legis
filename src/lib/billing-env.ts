import type { MpEnvironment } from "@/lib/env";
import type { BillingProvider, Settings } from "@/lib/settings";

// Regras para trocar o ambiente do Mercado Pago pelo painel. Funções puras, testadas em tests/billing-env.test.ts.

/** Frase que o administrador digita para confirmar a ida para produção. */
export const PROD_CONFIRM_PHRASE = "PRODUÇÃO";

/** Validade do último teste de conexão de produção exigido para trocar de ambiente. */
export const PROD_CHECK_MAX_AGE_MS = 24 * 60 * 60 * 1000;

type Billing = Settings["billing"];

export type BillingChange =
  | { ok: true; value: Billing; environmentChanged: boolean }
  | { ok: false; status: number; message: string };

/**
 * Valida e completa uma gravação da chave "billing".
 * - Ir para produção exige a frase de confirmação e um teste de conexão de produção com sucesso nas últimas 24 horas.
 * - Toda troca de ambiente desliga as cobranças, para que elas só voltem com uma decisão nova.
 * - O momento da troca é marcado pelo servidor.
 * - Trocar de banco só vale para um banco pronto, e também desliga as cobranças.
 */
export function applyBillingChange(
  before: Billing,
  next: Billing,
  opts: { confirm?: string | null; lastProdCheckOkAt?: string | null; now?: Date; readyProviders?: BillingProvider[] },
): BillingChange {
  const now = opts.now ?? new Date();
  // Troca de banco: o novo banco precisa estar pronto, e as cobranças desligam até uma decisão nova.
  if (next.provider !== before.provider) {
    if (!(opts.readyProviders ?? ["mercadopago"]).includes(next.provider)) {
      return { ok: false, status: 409, message: "Esse banco ainda não está ligado ao site. Nada foi alterado." };
    }
    if (next.environment !== before.environment) {
      return { ok: false, status: 422, message: "Troque o banco e o ambiente em momentos separados. Nada foi alterado." };
    }
    return { ok: true, environmentChanged: false, value: { ...before, provider: next.provider, enabled: false } };
  }
  if (next.environment === before.environment) {
    return { ok: true, environmentChanged: false, value: { ...next, environment_changed_at: before.environment_changed_at ?? null } };
  }
  if (next.environment === "prod") {
    if ((opts.confirm ?? "").trim().toUpperCase() !== PROD_CONFIRM_PHRASE) {
      return { ok: false, status: 422, message: `Para usar produção, digite ${PROD_CONFIRM_PHRASE} na confirmação.` };
    }
    const okAt = opts.lastProdCheckOkAt ? new Date(opts.lastProdCheckOkAt).getTime() : NaN;
    if (!Number.isFinite(okAt) || now.getTime() - okAt > PROD_CHECK_MAX_AGE_MS) {
      return { ok: false, status: 409, message: "Teste a conexão de produção (com sucesso) antes de trocar. Nada foi alterado." };
    }
  }
  return { ok: true, environmentChanged: true, value: { provider: next.provider, enabled: false, environment: next.environment, environment_changed_at: now.toISOString() } };
}

/** Campo do plano que guarda o ID do Mercado Pago em cada ambiente. */
export function planIdField(env: MpEnvironment): "mp_plan_id" | "mp_plan_id_prod" {
  return env === "prod" ? "mp_plan_id_prod" : "mp_plan_id";
}

/** Ambiente de um aviso do Mercado Pago: o campo live_mode do aviso, quando existe; senão, o ambiente em uso. */
export function webhookEnvironment(payload: { live_mode?: unknown }, active: MpEnvironment): MpEnvironment {
  if (payload.live_mode === true) return "prod";
  if (payload.live_mode === false) return "test";
  return active;
}
