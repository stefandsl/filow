"use client";

import { useEffect, useState } from "react";
import { t } from "@filow/core";
import { desktopBridge, type SetupDownloadStatus } from "@/lib/sessionUrl";
import { useUiLang } from "./LangSwitch";

export function SetupDownloadBar() {
  const [lang] = useUiLang();
  const [state, setState] = useState<SetupDownloadStatus | null>(null);
  useEffect(() => {
    const queue = desktopBridge()?.setupDownloads;
    if (!queue) return;
    let current = true;
    const off = queue.subscribe(value => { current = false; setState(value); });
    void queue.status().then(value => { if (current) setState(value); }).catch(() => {});
    return () => { current = false; off(); };
  }, []);
  if (!state) return null;
  const mb = new Intl.NumberFormat(lang, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 });
  return (
    <aside className="setup-transfer strip" aria-label={t("setup.label", lang)}>
      <span>{t(state.failed ? "settings.ai.err.download_failed" : "setup.getting", lang)}</span>
      <progress aria-label={t("setup.label", lang)} value={state.percent} max={100} />
      <span>{state.percent}% · {mb.format(state.loaded / 1e6)} / {mb.format(state.total / 1e6)}</span>
      {!state.failed && state.seconds !== null && <span>{t("setup.remaining", lang, { seconds: state.seconds })}</span>}
      {state.failed && <button className="btn" onClick={() => void desktopBridge()?.setupDownloads?.retry()}>{t("easy.retry", lang)}</button>}
    </aside>
  );
}
