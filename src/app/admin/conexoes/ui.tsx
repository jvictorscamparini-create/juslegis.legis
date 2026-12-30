"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmModal, formatCheck, Section, Toggle, type CheckInfo } from "@/components/admin/kit";
import { useToast } from "@/components/Toast";
import { LEGAL_CATEGORIES, LEGAL_CATEGORY_LABELS, type ConnectionKind, type LegalCategory, type Preset, type PublicConnection } from "@/lib/connections";
import type { AiProvider } from "@/lib/settings";

const small = { fontSize: 12.5, padding: "8px 14px", borderRadius: 9 } as const;

async function postJson(url: string, body: unknown, method = "POST") {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : { error: "Sem conexão com o servidor." };
  return { ok: !!res?.ok, data };
}

function Result({ check }: { check: CheckInfo }) {
  if (!check) return null;
  return <div className={check.ok ? "alert-ok" : "alert-err"} style={{ fontSize: 12 }}>{check.detail}</div>;
}

function KeyInput({ value, onChange, placeholder, disabled }: { value: string; onChange: (v: string) => void; placeholder: string; disabled?: boolean }) {
  return (
    <input
      className="input"
      type="password"
      autoComplete="off"
      spellCheck={false}
      placeholder={placeholder}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value.trim())}
      style={{ flex: 1, minWidth: 220 }}
    />
  );
}

/* ---------------- Modelos de IA: cole a chave e use ---------------- */

export type AiCardInfo = {
  provider: AiProvider;
  label: string;
  desc: string;
  example: string;
  source: "painel" | "ambiente" | null;
  last4: string | null;
  active: boolean;
  activeModel: string;
  recommended?: boolean;
};

export function AiQuickCard({ info, canStore, check }: { info: AiCardInfo; canStore: boolean; check: CheckInfo }) {
  const router = useRouter();
  const say = useToast();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckInfo>(info.active ? check : null);

  async function go(activate: boolean) {
    setBusy(true);
    const { ok, data } = await postJson("/api/admin/ai-quick", { provider: info.provider, key: key || undefined, activate });
    setBusy(false);
    if (!ok) {
      setResult({ ok: false, detail: data.error ?? "Não foi possível concluir.", at: new Date().toISOString() });
      return;
    }
    setKey("");
    setResult({ ok: !!data.ok, detail: data.detail, at: data.checkedAt });
    say(activate ? `${info.label} em uso com o modelo ${data.model}.` : "Chave salva com segurança.");
    router.refresh();
  }

  const hasKey = info.source !== null;
  return (
    <div style={{ border: `1px solid ${info.active ? "var(--gold)" : "var(--line)"}`, borderRadius: 14, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: 15 }}>
            {info.label} {info.recommended && <span className="tag tag-outline" style={{ marginLeft: 6 }}>Recomendado</span>}
          </div>
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2, lineHeight: 1.4 }}>{info.desc}</div>
        </div>
        <span className={`tag${info.active ? " tag-ok" : ""}`}>{info.active ? "Em uso" : hasKey ? "Chave salva" : "Sem chave"}</span>
      </div>
      {info.active && <div style={{ fontSize: 12, color: "var(--muted-2)" }}>Modelo em uso: <b>{info.activeModel || "nenhum"}</b> (troque em Modelos de IA)</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <KeyInput
          value={key}
          onChange={setKey}
          disabled={!canStore || busy}
          placeholder={info.source === "painel" ? `Chave salva · termina em ${info.last4}` : info.source === "ambiente" ? "Chave no servidor · cole para trocar" : "Cole a chave aqui"}
        />
        <button className="btn btn-dark" style={small} disabled={busy || (!key && !hasKey) || (!!key && key.length < 8)} onClick={() => go(true)}>
          {busy && <span className="spinner" />}
          {info.active ? (key ? "Salvar e testar" : "Testar") : "Salvar e usar"}
        </button>
        {!info.active && key && (
          <button className="btn btn-outline" style={small} disabled={busy || key.length < 8} onClick={() => go(false)}>Só salvar</button>
        )}
      </div>
      {!info.active && <span style={{ fontSize: 11.5, color: "var(--muted)" }}>&quot;Salvar e usar&quot; já escolhe o modelo {info.example} e faz um teste real.</span>}
      <Result check={result} />
    </div>
  );
}

/* ---------------- Servidores MCP, APIs e fontes jurídicas ---------------- */

const KIND_TEXT: Record<ConnectionKind, { item: string; none: string; another: string; address: string; addressHint: string; keyLabel: string; keyOptional: boolean }> = {
  mcp: { item: "servidor MCP", none: "Nenhum servidor MCP cadastrado ainda.", another: "+ Adicionar outro servidor MCP", address: "Endereço do servidor", addressHint: "https://… (o endereço que o fornecedor do MCP informa)", keyLabel: "Chave ou token", keyOptional: true },
  api: { item: "API", none: "Nenhuma API cadastrada ainda.", another: "+ Adicionar outra API", address: "Endereço da API", addressHint: "https://…", keyLabel: "Chave da API", keyOptional: true },
  legal: { item: "fonte jurídica", none: "Nenhuma fonte jurídica cadastrada ainda.", another: "+ Adicionar outra fonte jurídica", address: "Site oficial", addressHint: "ex.: tjgo.jus.br (domínios .jus.br, .gov.br, .leg.br, .mp.br ou .def.br)", keyLabel: "", keyOptional: true },
};

type FormValue = { name: string; url: string; secret: string; category: LegalCategory; header: string; prefix: string; notes: string };

function ConnectionForm({ kind, initial, onDone, onCancel, editing }: { kind: ConnectionKind; initial: FormValue & { id?: string; last4?: string | null }; onDone: (msg: string, check?: CheckInfo) => void; onCancel?: () => void; editing?: boolean }) {
  const [v, setV] = useState<FormValue>(initial);
  const [advanced, setAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = KIND_TEXT[kind];

  async function save() {
    setBusy(true);
    setError(null);
    const { ok, data } = await postJson("/api/admin/connections", {
      id: initial.id,
      kind,
      name: v.name,
      url: v.url,
      category: v.category,
      header: v.header,
      prefix: v.prefix,
      notes: v.notes,
      secret: v.secret || undefined,
    });
    if (!ok) {
      setBusy(false);
      setError(data.error ?? "Não foi possível salvar.");
      return;
    }
    const test = await postJson("/api/admin/connections/test", { id: data.connection.id });
    setBusy(false);
    onDone(editing ? "Alteração salva." : `${v.name} conectado.`, test.ok ? { ok: test.data.ok, detail: test.data.detail, at: test.data.checkedAt } : null);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="grid-auto">
        <label className="field">
          Nome
          <input className="input" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder={kind === "legal" ? "ex.: Tribunal de Justiça de Goiás" : "ex.: Meu servidor"} />
        </label>
        <label className="field">
          {t.address}
          <input className="input" value={v.url} onChange={(e) => setV({ ...v, url: e.target.value.trim() })} placeholder={t.addressHint} />
        </label>
        {kind === "legal" ? (
          <label className="field">
            Tipo de conteúdo
            <select className="select" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value as LegalCategory })}>
              {LEGAL_CATEGORIES.map((c) => <option key={c} value={c}>{LEGAL_CATEGORY_LABELS[c]}</option>)}
            </select>
          </label>
        ) : (
          <label className="field">
            {t.keyLabel} {t.keyOptional && <span className="hint">(se o serviço pedir)</span>}
            <KeyInput value={v.secret} onChange={(s) => setV({ ...v, secret: s })} placeholder={initial.last4 ? `Salva · termina em ${initial.last4} · cole para trocar` : "Cole a chave aqui"} />
          </label>
        )}
      </div>
      {kind === "api" && (
        <>
          <button type="button" className="btn-link" style={{ alignSelf: "flex-start" }} onClick={() => setAdvanced(!advanced)}>{advanced ? "Ocultar opções avançadas" : "Opções avançadas (cabeçalho da chave)"}</button>
          {advanced && (
            <div className="grid-auto">
              <label className="field">Cabeçalho<input className="input" value={v.header} onChange={(e) => setV({ ...v, header: e.target.value.trim() })} placeholder="Authorization" /><span className="hint">Onde a chave vai na chamada. Quase sempre Authorization.</span></label>
              <label className="field">Texto antes da chave<input className="input" value={v.prefix} onChange={(e) => setV({ ...v, prefix: e.target.value })} placeholder="Bearer " /><span className="hint">Ex.: &quot;Bearer &quot; ou &quot;APIKey &quot;. Deixe vazio se a API pedir só a chave.</span></label>
            </div>
          )}
        </>
      )}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button className="btn btn-dark" style={small} disabled={busy || !v.name.trim() || !v.url.trim()} onClick={save}>
          {busy && <span className="spinner" />}
          {busy ? "Salvando e testando…" : "Salvar e testar"}
        </button>
        {onCancel && <button className="btn btn-outline" style={small} onClick={onCancel} disabled={busy}>Cancelar</button>}
        {error && <span style={{ fontSize: 12.5, color: "var(--red)" }}>{error}</span>}
      </div>
    </div>
  );
}

function PresetCard({ kind, preset, canStore, onDone }: { kind: ConnectionKind; preset: Preset; canStore: boolean; onDone: (msg: string, check?: CheckInfo) => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsKey = kind !== "legal";

  async function connect() {
    setBusy(true);
    setError(null);
    const { ok, data } = await postJson("/api/admin/connections", { kind, name: preset.name, url: preset.url, category: preset.category, header: preset.header, prefix: preset.prefix, notes: preset.notes, secret: key || undefined });
    if (!ok) {
      setBusy(false);
      setError(data.error ?? "Não foi possível conectar.");
      return;
    }
    const test = await postJson("/api/admin/connections/test", { id: data.connection.id });
    setBusy(false);
    setKey("");
    onDone(`${preset.name} adicionado.`, test.ok ? { ok: test.data.ok, detail: test.data.detail, at: test.data.checkedAt } : null);
  }

  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 12, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{preset.name}</div>
          <div style={{ fontSize: 11.5, color: "var(--muted)", wordBreak: "break-all" }}>{preset.url}{preset.category ? ` · ${LEGAL_CATEGORY_LABELS[preset.category]}` : ""}</div>
          {preset.notes && <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 2 }}>{preset.notes}</div>}
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {needsKey && <KeyInput value={key} onChange={setKey} placeholder="Cole a chave aqui" disabled={busy || !canStore} />}
        <button className="btn btn-dark" style={small} disabled={busy || (needsKey && !key)} onClick={connect}>
          {busy && <span className="spinner" />}
          {needsKey ? "Conectar" : "Adicionar"}
        </button>
      </div>
      {error && <span style={{ fontSize: 12, color: "var(--red)" }}>{error}</span>}
    </div>
  );
}

function ConnectionRow({ c, onChanged }: { c: PublicConnection; onChanged: (msg: string, check?: CheckInfo) => void }) {
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [check, setCheck] = useState<CheckInfo>(c.last_check);

  async function toggle() {
    setBusy("toggle");
    await postJson("/api/admin/connections", { id: c.id, kind: c.kind, name: c.name, url: c.url, enabled: !c.enabled });
    setBusy(null);
    onChanged(c.enabled ? `${c.name} desativado.` : `${c.name} ativado.`);
  }
  async function toggleShare() {
    setBusy("share");
    await postJson("/api/admin/connections", { id: c.id, kind: c.kind, name: c.name, url: c.url, for_subscribers: !c.for_subscribers });
    setBusy(null);
    onChanged(c.for_subscribers ? `${c.name}: agora só você usa.` : `${c.name}: assinantes também podem usar.`);
  }
  async function test() {
    setBusy("test");
    const { ok, data } = await postJson("/api/admin/connections/test", { id: c.id });
    setBusy(null);
    setCheck(ok ? { ok: data.ok, detail: data.detail, at: data.checkedAt } : { ok: false, detail: data.error ?? "Falha no teste.", at: new Date().toISOString() });
  }
  async function remove() {
    setBusy("remove");
    await postJson("/api/admin/connections", { id: c.id }, "DELETE");
    setBusy(null);
    setConfirm(false);
    onChanged(`${c.name} removido.`);
  }

  return (
    <div style={{ borderTop: "1px solid var(--line-2)", padding: "12px 0", display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <Toggle on={c.enabled} onClick={busy ? undefined : toggle} label={c.enabled ? "Desativar" : "Ativar"} />
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{c.name}</div>
          <div style={{ fontSize: 11.5, color: "var(--muted)", wordBreak: "break-all" }}>
            {c.url}
            {c.kind === "legal" ? ` · ${LEGAL_CATEGORY_LABELS[c.category]}` : c.hasSecret ? ` · chave termina em ${c.last4}` : " · sem chave"}
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{formatCheck(check)}</div>
          {c.kind === "mcp" && (
            <div style={{ fontSize: 11.5, color: "var(--muted)", display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
              <Toggle on={c.for_subscribers} onClick={busy ? undefined : toggleShare} label={c.for_subscribers ? "Tirar dos assinantes" : "Liberar para os assinantes"} />
              {c.for_subscribers ? "Os assinantes também usam (com a sua chave)." : "Só você usa na IA. Os assinantes não veem."}
            </div>
          )}
        </div>
        <span className={`tag${!c.enabled ? "" : check?.ok ? " tag-ok" : check ? " tag-err" : ""}`}>{!c.enabled ? "Desativado" : check ? (check.ok ? "Funcionando" : "Com erro") : "Ativo · não testado"}</span>
        <button className="btn btn-outline" style={small} onClick={test} disabled={!!busy}>{busy === "test" && <span className="spinner" />}Testar</button>
        <button className="btn btn-outline" style={small} onClick={() => setEditing(!editing)} disabled={!!busy}>{editing ? "Fechar" : "Editar"}</button>
        <button className="btn-ghost" onClick={() => setConfirm(true)} disabled={!!busy}>Remover</button>
      </div>
      <Result check={check} />
      {editing && (
        <ConnectionForm
          kind={c.kind}
          editing
          initial={{ id: c.id, last4: c.last4, name: c.name, url: c.url, secret: "", category: c.category, header: c.header, prefix: c.prefix, notes: c.notes }}
          onCancel={() => setEditing(false)}
          onDone={(msg, chk) => { setEditing(false); if (chk) setCheck(chk); onChanged(msg); }}
        />
      )}
      {confirm && <ConfirmModal busy={busy === "remove"} message={`Remover ${c.name}? A chave guardada também será apagada.`} onCancel={() => setConfirm(false)} onConfirm={remove} />}
    </div>
  );
}

export function ConnectionsPanel({ kind, title, desc, connections, presets, canStore, missing }: { kind: ConnectionKind; title: string; desc: string; connections: PublicConnection[]; presets: Preset[]; canStore: boolean; missing: string[] }) {
  const router = useRouter();
  const say = useToast();
  const [adding, setAdding] = useState(false);
  const [last, setLast] = useState<CheckInfo>(null);
  const t = KIND_TEXT[kind];
  const used = new Set(connections.map((c) => c.url.replace(/\/+$/, "")));
  const free = presets.filter((p) => !used.has(p.url.replace(/\/+$/, "")));

  const done = (msg: string, check?: CheckInfo) => {
    say(msg);
    setLast(check ?? null);
    setAdding(false);
    router.refresh();
  };

  return (
    <>
      {kind !== "legal" && !canStore && (
        <div className="alert-err" style={{ fontSize: 12.5 }}>
          Ainda não dá para guardar chaves por esta tela. Falta no servidor: {missing.join("; ") || "APP_SECRETS_KEY"}.
        </div>
      )}
      {free.length > 0 && (
        <Section title="Conectar com um clique" desc={kind === "legal" ? "Sites oficiais prontos. Clique em Adicionar." : "Endereço já preenchido. Cole a chave e clique em Conectar; o teste roda sozinho."}>
          <div className="grid-auto" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))" }}>
            {free.map((p) => <PresetCard key={p.url} kind={kind} preset={p} canStore={canStore} onDone={done} />)}
          </div>
        </Section>
      )}
      <Section title={title} desc={desc}>
        <Result check={last} />
        <div>
          {connections.map((c) => <ConnectionRow key={c.id} c={c} onChanged={(msg) => { say(msg); router.refresh(); }} />)}
        </div>
        {!connections.length && <div className="empty">{t.none}</div>}
        {adding ? (
          <ConnectionForm
            kind={kind}
            initial={{ name: "", url: "", secret: "", category: "case_law", header: "Authorization", prefix: "Bearer ", notes: "" }}
            onCancel={() => setAdding(false)}
            onDone={done}
          />
        ) : (
          <div><button className="btn btn-outline" style={small} onClick={() => setAdding(true)}>{t.another}</button></div>
        )}
      </Section>
    </>
  );
}
