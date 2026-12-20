"use client";
// Settings: the online model of each task with what Filow measured about it, or that it did not.
import { useLang, useT } from "@filow/ui";
import { MODEL_SAFETY, measured, modelTitle, numberValues, type ListedTask, type OnlineTask } from "@/lib/modelNumbers";

/** "12 of 12 test tasks usable, about 14 s and $0.055 each." and the safety checks. */
export function ModelNumbers({ task, model }: { task: OnlineTask; model: string }) {
  const t = useT(), lang = useLang();
  const m = measured(task, model), safety = MODEL_SAFETY[model];
  return (
    <span className="hint" data-model-numbers={task}>
      {m ? t(task === "decisions" ? "settings.online.decisionNumbers" : "settings.online.numbers", numberValues(m, lang)) : t("settings.online.notMeasured")}{" "}
      {safety ? t("settings.online.safety", { passed: String(safety.passed), checks: String(safety.checks) }) : t("settings.online.noSafety")}
    </span>
  );
}

export function OnlineModels({ models }: { models: Array<{ task: ListedTask; model: string }> }) {
  const t = useT();
  return (
    <section className="strip" data-setting="online-models">
      <h2>{t("settings.online.heading")}</h2>
      <p className="hint">{t("settings.online.hint")}</p>
      <dl className="online-models">
        {models.map(({ task, model }) => (
          <div key={task}>
            <dt>{t(`settings.online.${task}`)}</dt>
            <dd><strong>{modelTitle(model)}</strong> <ModelNumbers task={task} model={model} /></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
