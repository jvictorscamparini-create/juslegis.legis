// Ponto de entrada na Cloudflare: o site gerado pelo OpenNext mais o agendador diário.
// O agendador chama o ciclo das assinaturas do Inter uma vez por dia (veja "triggers" no wrangler.jsonc).

// @ts-expect-error O arquivo é gerado no build (opennextjs-cloudflare build).
import handler from "../.open-next/worker.js";
import { cronToken } from "../src/lib/cron-token";

// @ts-expect-error O arquivo é gerado no build.
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "../.open-next/worker.js";

type Env = { APP_SECRETS_KEY?: string; NEXT_PUBLIC_SITE_URL?: string } & Record<string, unknown>;
type Ctx = { waitUntil(p: Promise<unknown>): void };
type Handler = { fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> };

const site = handler as Handler;

const worker = {
  fetch(request: Request, env: Env, ctx: Ctx) {
    return site.fetch(request, env, ctx);
  },
  async scheduled(_event: unknown, env: Env, ctx: Ctx) {
    const token = await cronToken(env.APP_SECRETS_KEY);
    if (!token) return;
    const base = (env.NEXT_PUBLIC_SITE_URL || "https://localhost").replace(/\/+$/, "");
    const request = new Request(`${base}/api/billing/inter/ciclo`, { method: "POST", headers: { "x-ciclo-token": token } });
    ctx.waitUntil(site.fetch(request, env, ctx));
  },
};

export default worker;
