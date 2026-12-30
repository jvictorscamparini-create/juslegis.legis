import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SECRET_NAMES } from "@/lib/secrets";

// A regra do banco (integration_secrets_name_check) precisa aceitar todo nome que o painel salva.
describe("nomes de credenciais no banco", () => {
  it("a última migração da regra lista todos os nomes do painel", () => {
    const dir = path.resolve(__dirname, "../supabase/migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const last = files.filter((f) => readFileSync(path.join(dir, f), "utf8").includes("integration_secrets_name_check")).pop();
    expect(last).toBeTruthy();
    const sql = readFileSync(path.join(dir, last!), "utf8");
    const allowed = new Set([...sql.matchAll(/'([A-Z0-9_]+)'/g)].map((m) => m[1]));
    for (const name of SECRET_NAMES) expect(allowed.has(name), name).toBe(true);
  });
});
