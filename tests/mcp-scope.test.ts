import { describe, expect, it } from "vitest";
import { mcpServersFor, parseConnections } from "@/lib/connections";

const list = parseConnections([
  { id: "a", kind: "mcp", name: "Mercado Pago MCP", url: "https://mcp.mercadopago.com/mcp" },
  { id: "b", kind: "mcp", name: "Fonte liberada", url: "https://exemplo.com/mcp", for_subscribers: true },
  { id: "c", kind: "mcp", name: "Desligado", url: "https://exemplo.com/mcp2", enabled: false, for_subscribers: true },
  { id: "d", kind: "legal", name: "TJGO", url: "tjgo.jus.br" },
]);

describe("mcpServersFor", () => {
  it("conexões antigas ficam só para o administrador", () => {
    expect(list.find((c) => c.id === "a")?.for_subscribers).toBe(false);
  });
  it("o administrador usa todos os MCP ativos", () => {
    expect(mcpServersFor(list, true).map((c) => c.id)).toEqual(["a", "b"]);
  });
  it("o assinante usa só os MCP ativos liberados", () => {
    expect(mcpServersFor(list, false).map((c) => c.id)).toEqual(["b"]);
  });
});
