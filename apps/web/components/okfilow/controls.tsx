"use client";

// The plain controls of OK Filow, shared by the panel and the pill next to the pointer: the eye
// (whether a question takes the screen with it; lib/buddy/sees.ts) as a switch and as a button,
// Pause, Resume and Stop for the answer (docs/okfilow/PILL.md). Nothing here decides anything: the
// panel owns the state.
import { OutboundIcon } from "@/app/okfilow/outbound-ui";
import { keyLabel as shownKey, withKey, type PillView } from "@/lib/buddy/pill";
import { useEffect, useState, type ReactNode } from "react";
import { checkShortcut, pressedShortcut } from "@/lib/buddy/shortcut";
import type { OkfKey } from "@/lib/buddy/text";

type T = (k: OkfKey) => string;

/** An eye, or an eye struck through: the same mark on the switch and on the pill while asking. */
export function EyeIcon({ off = false, size = 16 }: { off?: boolean; size?: number }) {
  return (
    <svg className="okf-eye" width={size} height={size} viewBox="0 0 16 16" aria-hidden focusable="false">
      <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" />
      <circle cx="8" cy="8" r="2" />
      {off && <path d="M2.5 13.5 13.5 2.5" />}
    </svg>
  );
}

/**
 * One room for several labels: as wide as the widest of them, only `show` visible. What stands in it
 * can change (Pause to Resume, one status to another) without anything around it moving.
 */
export function Slot({ labels, show, className = "" }: { labels: Array<{ key: string; text: string }>; show: string; className?: string }) {
  return (
    <span className={"okf-slot" + (className ? " " + className : "")}>
      {labels.map((l) => (
        <span key={l.key} className={l.key === show ? "okf-slot-on" : "okf-slot-off"} aria-hidden={l.key === show ? undefined : true}>{l.text}</span>
      ))}
    </span>
  );
}

/**
 * The eye as a button: a click opens or closes it (the same setting as the switch "Look at my
 * screen"). It shows the setting as it is now, in a word as well as with the icon. Its name is what
 * a click does; `keyLabel` is its shortcut ("" when it has none).
 */
export function EyeButton({ open, t, keyLabel, onToggle }: { open: boolean; t: T; keyLabel: string; onToggle: () => void }) {
  const name = t(open ? "eyeClose" : "seeScreen");
  return (
    <button type="button" className={"okf-ctl okf-ctl--eye" + (open ? "" : " okf-ctl--shut")} aria-pressed={open} aria-label={name} title={withKey(name, keyLabel)} onClick={onToggle} data-testid="okf-eye">
      <EyeIcon off={!open} size={15} />
      <Slot show={open ? "on" : "off"} labels={[{ key: "on", text: t("seeStateOn") }, { key: "off", text: t("seeStateOff") }]} />
    </button>
  );
}

/**
 * Pause while the answer goes on, Resume while it is paused or was stopped: one button, so the
 * keyboard focus stays on it when it changes, and one room for both words, so nothing moves.
 */
export function PauseButton({ state, t, keyLabel, onPause, onResume }: { state: "pause" | "resume"; t: T; keyLabel: string; onPause: () => void; onResume: () => void }) {
  const name = t(state === "pause" ? "pauseHint" : "resumeHint");
  return (
    <button type="button" className={"okf-ctl okf-ctl--" + state} aria-label={name} title={withKey(name, keyLabel)} onClick={state === "pause" ? onPause : onResume} data-testid={"okf-" + state}>
      {state === "pause"
        ? <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden focusable="false"><rect x="1" width="3" height="10" rx="1" /><rect x="6" width="3" height="10" rx="1" /></svg>
        : <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden focusable="false"><path d="M1.5 0.6v8.8a.6.6 0 0 0 .9.5l7-4.4a.6.6 0 0 0 0-1L2.4.1a.6.6 0 0 0-.9.5Z" /></svg>}
      <Slot show={state} labels={[{ key: "pause", text: t("pause") }, { key: "resume", text: t("resume") }]} />
    </button>
  );
}

/**
 * The controls of an answer, the same on the pill and on the panel's row: Pause or Resume, then
 * Stop while the answer is in progress. `view` says which (lib/buddy/pill.ts pillView).
 */
/** `timer`: shown right before Stop, only while Stop shows (the panel's elapsed time). */
export function AnswerControls({ view, t, pauseKey, onAction, pill = false, timer }: { view: Pick<PillView, "first" | "stop">; t: T; pauseKey: string; onAction: (action: "pause" | "resume" | "stop") => void; pill?: boolean; timer?: ReactNode }) {
  if (!view.first && !view.stop) return null;
  return (
    <span className={"okf-ctls" + (pill ? " okf-ctls--pill" : "")} data-testid="okf-ctls">
      {view.first && <PauseButton state={view.first} t={t} keyLabel={pauseKey} onPause={() => onAction("pause")} onResume={() => onAction("resume")} />}
      {view.stop && timer}
      <StopButton active={view.stop} t={t} onStop={() => onAction("stop")} pill={pill} />
    </span>
  );
}

/**
 * Stops the answer. Shown only while an answer is in progress; the caller keeps the room for it so
 * nothing moves when it comes and goes. `pill`: the compact form next to the pointer.
 */
export function StopButton({ active, t, onStop, pill = false }: { active: boolean; t: T; onStop: () => void; pill?: boolean }) {
  if (!active) return null;
  return (
    <button type="button" className={"okf-stop" + (pill ? " okf-stop--pill" : "")} aria-label={t("stopHint")} title={t("stopHint")} onClick={onStop} data-testid="okf-stop">
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden focusable="false"><rect width="10" height="10" rx="2" /></svg>
      <span>{t("stop")}</span>
      {pill && <kbd>Esc</kbd>}
    </button>
  );
}

/**
 * The switch. `on`: questions take the screen with them. `slow`: looking is slow on this PC (said,
 * the user still chooses). `leaves`: answers come from online, so with the switch on pictures of the
 * screen go to `who` (the same mark as the "going outside" signal; the notice and the yes it needs
 * are the panel's, unchanged) and with it off none leave.
 */
export function SeeScreenSwitch({ on, slow, leaves, who, t, onChange, keyLabel = "", id = "okf-see" }: { on: boolean; slow: boolean; leaves: boolean; who: string; t: T; onChange: (next: boolean) => void; keyLabel?: string; id?: string }) {
  const described = [`${id}-what`, leaves ? `${id}-out` : "", keyLabel ? `${id}-key` : ""].filter(Boolean).join(" ");
  return (
    <div className="okf-see" data-testid="okf-see">
      <button type="button" role="switch" aria-checked={on} aria-describedby={described} className={"okf-see-switch" + (on ? " okf-see-switch--on" : "")} onClick={() => onChange(!on)}>
        <EyeIcon off={!on} />
        <span className="okf-see-name">{t("seeScreen")}</span>
        <span className="okf-see-state">{t(on ? "seeStateOn" : "seeStateOff")}</span>
        <span className="okf-see-track" aria-hidden><i /></span>
      </button>
      <p id={`${id}-what`} className="okf-see-what">
        {t(on ? "seeOn" : "seeOff")}
        {slow && <> <span className="okf-see-slow">{t("seeSlow")}</span></>}
      </p>
      {/* Answers from online: always one line here (so nothing moves), saying where the pictures go or that none leave. */}
      {leaves && (
        <p id={`${id}-out`} className={"okf-see-out" + (on ? "" : " okf-see-out--kept")}>
          {on && <OutboundIcon />}
          <span>{on ? t("seeLeaves").replace("{names}", who) : t("seeKept")}</span>
        </p>
      )}
      {/* The eye's shortcut, from anywhere on this PC. */}
      {keyLabel && <p id={`${id}-key`} className="okf-see-key">{t("eyeKey").replace("{key}", keyLabel)}</p>}
    </div>
  );
}

/**
 * One of the pill's two shortcuts: a short list to choose from (the last entry is "no shortcut").
 * `state` "taken": Windows refused the key because another app has it, said in plain words.
 */
/**
 * A global shortcut: a choice from the list, or keys the user records (Record, then the keys; Esc cancels).
 * A recorded shortcut that Windows or another OK Filow key already uses, or that typing could set off, is
 * refused with the reason (lib/buddy/shortcut.ts); `others`: the other OK Filow shortcuts, `talk`: the talk chord.
 */
export function KeyChoice({ label, value, choices, state, others = [], talk, t, onChange }: { label: string; value: string; choices: string[]; state?: string; others?: string[]; talk?: string; t: T; onChange: (next: string) => void }) {
  const [recording, setRecording] = useState(false);
  const [note, setNote] = useState<{ key: OkfKey; block: boolean } | null>(null);
  const othersKey = others.join(" ");
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      // a held key repeats (Enter held on Record would click it again and again): swallow the repeats
      if (e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const p = pressedShortcut(e);
      if (!p) return;
      // the recorded keys go nowhere else
      e.preventDefault();
      e.stopPropagation();
      setRecording(false);
      if ("cancel" in p) return;
      if ("win" in p) return setNote({ key: "keyWin", block: true });
      if ("unsupported" in p) return setNote({ key: "keyUnsupported", block: true });
      const c = checkShortcut(p.choice, { others: othersKey ? othersKey.split(" ") : [], talk });
      if (c.block) return setNote({ key: c.block, block: true });
      setNote(c.warn ? { key: c.warn, block: false } : null);
      onChange(p.choice);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, othersKey, talk, onChange]);
  // a recorded shortcut is not in the list: it is shown first
  // Checked again on every render: the talk keys or another OK Filow key may have changed since it was recorded.
  const clash = value !== "none" && !recording && !note ? checkShortcut(value, { others: othersKey ? othersKey.split(" ") : [], talk }).block : undefined;
  const shown = note ?? (clash && clash !== "keyNeedsMods" && clash !== "keyAltGr" && clash !== "keyUnsupported" ? { key: clash, block: true } : null);
  const options = choices.includes(value) ? choices : [value, ...choices];
  return (
    <>
      <label className="okf-row okf-key-row">
        <span>{label}</span>
        <span className="okf-key-pick">
        <select value={value} disabled={recording} onChange={(e) => { setNote(null); onChange(e.target.value); }}>
          {options.map((k) => <option key={k} value={k}>{shownKey(k) || t("keyNone")}</option>)}
        </select>
        <button type="button" className="okf-link okf-key-record" aria-pressed={recording} onClick={() => { setNote(null); setRecording((r) => !r); }}>
          {recording ? t("keyRecordCancel") : t("keyRecord")}
        </button>
        </span>
      </label>
      {recording && <p className="okf-hint okf-key-note" role="status">{t("keyRecording")}</p>}
      {shown && <p className={(shown.block ? "okf-warn" : "okf-hint") + " okf-key-note"} role="status">{t(shown.key)}</p>}
      {state === "taken" && <p className="okf-warn okf-key-taken" role="status">{t("keyTaken").replace("{key}", shownKey(value))}</p>}
    </>
  );
}
