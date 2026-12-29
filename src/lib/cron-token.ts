// Senha do ciclo diário, derivada da chave mestra do servidor (APP_SECRETS_KEY). O agendador da Cloudflare
// calcula a mesma senha; quem não tem a chave mestra não consegue chamar o ciclo.

export async function cronToken(masterKey: string | undefined | null): Promise<string | null> {
  if (!masterKey) return null;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(masterKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("ciclo-diario-cobrancas"));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Comparação em tempo constante. */
export function sameToken(a: string | null, b: string | null): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
