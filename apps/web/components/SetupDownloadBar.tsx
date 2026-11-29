"use client";

import { useEffect, useState } from "react";
import { t, type I18nKey, type Lang } from "@filow/core";
import { desktopBridge, type SetupDownloadStatus } from "@/lib/sessionUrl";
import { localAiText } from "@/lib/localAiStatus";
import { useUiLang } from "./LangSwitch";

export function useSetupDownloadStatus() {
  const [state, setState] = useState<SetupDownloadStatus | null>(null);
  useEffect(() => {
    const queue = desktopBridge()?.setupDownloads;
    if (!queue) return;
    let current = true;
    const off = queue.subscribe(value => { current = false; setState(value); });
    void queue.status().then(value => { if (current) setState(value); }).catch(() => {});
    return () => { current = false; off(); };
  }, []);
  return state;
}

export function SetupDownloadBar() {
  const [lang] = useUiLang();
  const state = useSetupDownloadStatus();
  return state && <SetupProgressView lang={lang} state={state} />;
}

export function SetupProgressView({ lang, state }: { lang: Lang; state: SetupDownloadStatus }) {
  const seconds = state.seconds;
  const duration = seconds !== null && seconds > 0 && seconds <= 86400 ? new Intl.NumberFormat(lang, {
    style: "unit", unit: seconds >= 3600 ? "hour" : "minute", maximumFractionDigits: 1,
  }).format(seconds >= 3600 ? seconds / 3600 : Math.ceil(seconds / 60)) : null;
  const name = t(`catalog.${state.name}` as I18nKey, lang);
  const runtime = state.runtime;
  const cause = runtime ? localAiText({ ...runtime, pct: 0, error: "", version: "" }, (key, vars) => t(key, lang, vars))
    : t(state.errorKey || "setup.itemFailed", lang, { name });
  const percent = new Intl.NumberFormat(lang, { style: "percent" }).format(state.percent / 100);
  const mb = new Intl.NumberFormat(lang, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 });
  return (
    <aside className="setup-transfer strip" aria-label={t("setup.label", lang)}>
      <span>{state.failed ? <>
        {(runtime || state.errorKey && state.errorKey !== "setup.itemFailed") && <strong>{name} </strong>}
        {cause} {runtime?.state === "manual" && <code>{runtime.command}</code>}
      </> : t("setup.getting", lang)}</span>
      <progress aria-label={t("setup.label", lang)} value={state.percent} max={100} />
      <span>{percent} · {mb.format(state.loaded / 1e6)} / {mb.format(state.total / 1e6)}</span>
      {!state.failed && duration && <span>{t("setup.remaining", lang, { duration })}</span>}
      <button className="btn" onClick={() => void desktopBridge()?.setupDownloads?.cancel()}>{t("settings.stop", lang)}</button>
      {state.failed && <button className="btn" onClick={() => void desktopBridge()?.setupDownloads?.retry()}>{t("easy.retry", lang)}</button>}
    </aside>
  );
}
