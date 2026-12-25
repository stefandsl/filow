"use client";
import { STAGES, type SpeedRecord, type Stage } from "@/lib/buddy/speed";
import type { OkfKey } from "@/lib/buddy/text";

const STAGE_KEY: Record<Stage, OkfKey> = { listen: "speedListen", look: "speedLook", think: "speedThink", reply: "speedReply" };
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const pct = (ms: number, scale: number) => `${((ms / scale) * 100).toFixed(3)}%`;

/**
 * The last answers' speed, one bar each, a colour per stage (idea from freefall's History window, MIT:
 * github.com/walidboulanouar/freefall). Bars share one scale: the slowest answer fills its bar.
 * Closed until opened; nothing kept yet: no section.
 */
export function SpeedHistory({ records, t, lang }: { records: SpeedRecord[]; t: (k: OkfKey) => string; lang: string }) {
  if (!records.length) return null;
  const total = (r: SpeedRecord) => r.first ?? STAGES.reduce((s, k) => s + (r.stages[k] ?? 0), 0);
  const scale = Math.max(1, ...records.map(total));
  const clock = new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit" });
  return (
    <details className="okf-speed">
      <summary>{t("speedTitle")}</summary>
      <p className="okf-hint">{t("speedHint")}</p>
      <ul className="okf-speed-legend">
        {STAGES.map((s) => <li key={s} data-stage={s}>{t(STAGE_KEY[s])}</li>)}
      </ul>
      <ul className="okf-speed-list">
        {records.map((r) => {
          const parts = STAGES.filter((s) => r.stages[s] !== undefined);
          const end = r.first !== null ? secs(r.first) : t(r.end === "error" ? "speedError" : "speedStopped");
          const label = [clock.format(r.at), t(r.kind === "voice" ? "speedVoice" : "speedTyped"), end, ...parts.map((s) => `${t(STAGE_KEY[s])} ${secs(r.stages[s]!)}`)].join(", ");
          return (
            <li key={`${r.at}-${r.end}`} className="okf-speed-row">
              <span className="okf-sr">{label}</span>
              <span className="okf-speed-when" aria-hidden>{clock.format(r.at)}</span>
              <span className="okf-speed-bar" aria-hidden>
                {parts.map((s) => <span key={s} className="okf-speed-seg" data-stage={s} style={{ width: pct(r.stages[s]!, scale) }} title={`${t(STAGE_KEY[s])} ${secs(r.stages[s]!)}`} />)}
              </span>
              <span className="okf-speed-time" aria-hidden>{end}</span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
