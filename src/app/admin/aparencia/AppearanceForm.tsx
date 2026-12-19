"use client";

import { useState } from "react";
import { SaveSettingButton, Section } from "@/components/admin/kit";
import type { Settings } from "@/lib/settings";

const PRESETS: [string, string][] = [
  ["Dourado (padrão)", "#b9965b"],
  ["Azul", "#3e5c8f"],
  ["Verde", "#2f6b4c"],
  ["Vinho", "#8a3b4a"],
  ["Roxo", "#6b4c9a"],
  ["Grafite", "#4f5156"],
];

export default function AppearanceForm({ initial }: { initial: Settings["appearance"] }) {
  const [v, setV] = useState(initial);
  const valid = /^#[0-9a-fA-F]{6}$/.test(v.accent);
  return (
    <Section title="Cor de destaque" desc="Usada nos botões dourados, nos detalhes e nos destaques de todo o site. A troca aparece em até um minuto.">
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {PRESETS.map(([label, color]) => (
          <button
            key={color}
            type="button"
            onClick={() => setV({ accent: color })}
            className="btn btn-outline"
            style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", fontSize: 13, borderColor: v.accent.toLowerCase() === color ? "var(--ink)" : undefined }}
          >
            <span style={{ width: 16, height: 16, borderRadius: 4, background: color, display: "inline-block" }} />
            {label}
          </button>
        ))}
      </div>
      <div className="grid-auto">
        <label className="field">
          Outra cor
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <input type="color" value={valid ? v.accent : "#b9965b"} onChange={(e) => setV({ accent: e.target.value })} style={{ width: 46, height: 38, border: "none", background: "none", padding: 0 }} />
            <input className="input" value={v.accent} onChange={(e) => setV({ accent: e.target.value.trim() })} placeholder="#b9965b" />
          </div>
          <span className="hint">{valid ? "Formato certo." : "Use o formato #RRGGBB, por exemplo #3e5c8f."}</span>
        </label>
        <div className="field">
          Prévia
          <div style={{ display: "flex", gap: 10, alignItems: "center", padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 10, background: "var(--ink)" }}>
            <span style={{ background: valid ? v.accent : "#b9965b", color: "var(--ink)", borderRadius: 8, padding: "7px 14px", fontSize: 13, fontWeight: 600 }}>Botão</span>
            <span style={{ color: valid ? v.accent : "#b9965b", fontSize: 13, fontWeight: 600 }}>Texto em destaque</span>
          </div>
        </div>
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        {valid && <SaveSettingButton settingKey="appearance" value={{ accent: v.accent.toLowerCase() }} what="a cor de destaque do site" />}
        <button type="button" className="btn btn-outline" style={{ fontSize: 13, padding: "9px 16px" }} onClick={() => setV({ accent: "#b9965b" })}>
          Voltar ao dourado
        </button>
      </div>
    </Section>
  );
}
