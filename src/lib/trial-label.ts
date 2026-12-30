/** Duração do teste gratuito como aparece para o visitante ("72 horas", "7 dias"); null quando não há teste. */
export function trialLabel(days: number | null | undefined): string | null {
  if (!days || days <= 0) return null;
  if (days <= 3) return `${days * 24} horas`;
  return days === 1 ? "1 dia" : `${days} dias`;
}
