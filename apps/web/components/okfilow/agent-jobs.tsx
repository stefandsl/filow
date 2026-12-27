"use client";
// The agent jobs of the OK Filow panel ("agent, ..." requests run by Codex or Claude Code): the six
// newest, each with its state, its summary, Open, Folder, and Stop while it runs or Remove after.
import type { OkFilowBridge, OkFilowJob } from "@/lib/buddy/bridge";
import type { OkfKey } from "@/lib/buddy/text";

type Props = {
  jobs: OkFilowJob[];
  agents: Pick<OkFilowBridge["agents"], "open" | "stop" | "remove">;
  /** The list after Stop or Remove, as the desktop app sends it back. */
  onJobs: (jobs: OkFilowJob[]) => void;
  t: (k: OkfKey) => string;
};

export function AgentJobs({ jobs, agents, onJobs, t }: Props) {
  return (
    <section className="okf-jobs" aria-label={t("agentsTitle")}>
      <h2>{t("agentsTitle")}</h2>
      {jobs.length === 0 && <p className="okf-hint">{t("agentsHint")}</p>}
      {jobs.slice(0, 6).map((j) => (
        <article key={j.id} className={"okf-job okf-job--" + j.status}>
          <header>
            <strong>{j.title}</strong>
            <span className="okf-chip">{t(j.status === "running" ? "agentRunning" : j.status === "done" ? "agentDoneLabel" : j.status === "failed" ? "agentFailedLabel" : "agentStoppedLabel")}</span>
          </header>
          {j.summary && <p>{j.summary}</p>}
          <div className="okf-job-actions">
            {j.artifacts[0] && <button type="button" onClick={() => void agents.open(j.artifacts[0])}>{t("agentOpen")}</button>}
            <button type="button" onClick={() => void agents.open(j.dir)}>{t("agentFolder")}</button>
            {j.status === "running"
              ? <button type="button" onClick={() => void agents.stop(j.id).then(onJobs)}>{t("agentStop")}</button>
              : <button type="button" onClick={() => void agents.remove(j.id).then(onJobs)}>{t("agentRemove")}</button>}
          </div>
        </article>
      ))}
    </section>
  );
}
