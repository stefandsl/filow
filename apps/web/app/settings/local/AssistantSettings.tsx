"use client";

// Settings > Assistants on this PC: coding assistants (Claude Code, Codex, Cursor) connect to Filow over MCP
// (apps/desktop/assistants.js). Off until the user switches it on; reading the talking points and asking OK
// Filow each have their own switch. A key is shown once, inside the command that uses it, and kept nowhere here.
import { useEffect, useId, useState } from "react";
import { useLang, useT } from "@filow/ui";
import type { I18nKey } from "@filow/core";

export type AssistantStatus = { on: boolean; points: boolean; ask: boolean; hasKey: boolean; state: "off" | "on" | "busy" | "failed"; windows: boolean; url: string; last: { name: string; tool: string; at: number } | null };
type AssistantPatch = { on?: boolean; points?: boolean; ask?: boolean; newKey?: boolean };
type AssistantBridge = { status(): Promise<AssistantStatus>; configure(patch: AssistantPatch): Promise<{ status: AssistantStatus; key?: string }>; copy(text: string): Promise<void> };
const bridge = () => (globalThis as { filow?: { assistants?: AssistantBridge } }).filow?.assistants ?? null;

const STATES: Record<AssistantStatus["state"], I18nKey> = { on: "assistants.stateOn", off: "assistants.stateOff", busy: "assistants.stateBusy", failed: "assistants.stateFailed" };

/** The commands that connect each assistant, one at a time: they work in every Windows terminal. Codex takes a key only from an environment variable. */
export function connectCommands(url: string, key: string, windows: boolean): { name: string; command: string }[] {
  return [
    { name: "Claude Code", command: `claude mcp add --transport http --scope user filow ${url} --header "Authorization: Bearer ${key}"` },
    { name: "Codex 1/2", command: windows ? `setx FILOW_KEY ${key}` : `export FILOW_KEY=${key}` },
    { name: "Codex 2/2", command: `codex mcp add filow --url ${url} --bearer-token-env-var FILOW_KEY` },
  ];
}

export function AssistantSettings() {
  const t = useT();
  const lang = useLang();
  const id = useId();
  const [s, setS] = useState<AssistantStatus | null>(null);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; key: I18nKey } | null>(null);

  // "Last used" moves while the page is open.
  useEffect(() => {
    const b = bridge();
    if (!b) return;
    let live = true;
    const read = () => void b.status().then((next) => { if (live) setS(next); }).catch(() => {});
    read();
    const timer = setInterval(read, 5000);
    return () => { live = false; clearInterval(timer); };
  }, []);

  if (!s) return null;
  const change = async (patch: AssistantPatch) => {
    setBusy(true);
    setNote(null);
    try {
      const r = await bridge()!.configure(patch);
      setS(r.status);
      if (r.key || !r.status.on) setKey(r.key ?? "");
    } catch {
      setNote({ ok: false, key: "assistants.failed" });
    } finally {
      setBusy(false);
    }
  };
  const copy = async (text: string) => {
    const ok = await bridge()!.copy(text).then(() => true, () => false);
    setNote({ ok, key: ok ? "assistants.copied" : "assistants.copyFailed" });
  };
  const check = (name: "on" | "points" | "ask", off = false) => (
    <label className="row freellm-check">
      <input type="checkbox" data-act={name} checked={s[name]} disabled={busy || off} onChange={(e) => void change({ [name]: e.target.checked })} />
      <span>{t(`assistants.${name}`)}</span>
    </label>
  );
  const bad = s.state === "busy" || s.state === "failed";
  return (
    <section className="strip assistants" id="assistants" aria-labelledby={`${id}-title`}>
      <div className="label" id={`${id}-title`}>{t("assistants.title")}</div>
      <div className="hint">{t("assistants.intro")}</div>
      <div className="hint">{t("assistants.privacy")}</div>
      {check("on")}
      {check("points", !s.on)}
      {check("ask", !s.on)}
      <div className="hint" role="status">
        <span className={bad ? "chip err freellm-note" : undefined}>{t(STATES[s.state], { url: s.url })}</span>
        {s.state === "on" && <>{" · "}{s.last ? t("assistants.last", { name: s.last.name, time: new Date(s.last.at).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" }) }) : t("assistants.never")}</>}
      </div>
      {key && s.on && (
        <div className="assistants-key">
          <p className="hint">{t("assistants.keyOnce")}</p>
          {connectCommands(s.url, key, s.windows).map((c) => (
            <div key={c.name} className="assistants-command">
              <span>{c.name}</span>
              <code tabIndex={0}>{c.command}</code>
              <button type="button" className="btn" aria-label={`${t("assistants.copy")}: ${c.name}`} onClick={() => void copy(c.command)}>{t("assistants.copy")}</button>
            </div>
          ))}
          <p className="hint">{t("assistants.codexNote")}</p>
        </div>
      )}
      {s.on && (
        <div className="row">
          <button type="button" className="btn" data-act="newKey" disabled={busy} onClick={() => void change({ newKey: true })}>{t("assistants.newKey")}</button>
          <span className="hint">{t("assistants.newKeyHint")}</span>
        </div>
      )}
      <div className="hint" role="status" aria-live="polite">{note && <span className={`chip ${note.ok ? "live" : "err"} freellm-note`}>{t(note.key)}</span>}</div>
    </section>
  );
}
