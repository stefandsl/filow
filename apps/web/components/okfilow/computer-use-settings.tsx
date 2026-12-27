"use client";
// The computer use settings of the OK Filow panel (X-14 pilot): the switch, and when it is on, which
// driver acts (Filow, or the optional agent-desktop download) with Download or Remove for that file.
import { useState } from "react";
import type { OkFilowBridge, OkFilowStatus } from "@/lib/buddy/bridge";
import type { OkfKey } from "@/lib/buddy/text";

type AssetOp = NonNullable<NonNullable<OkFilowBridge["computerUse"]>["asset"]>;
/** The agent-desktop file: whether this build offers it, whether it is on this PC, and its size and hash. */
export type DriverAsset = NonNullable<Awaited<ReturnType<AssetOp>>>;

type Props = {
  bridge: Pick<OkFilowBridge, "computerUse" | "status">;
  status: OkFilowStatus;
  /** null until the desktop app has answered, or when it has no driver to offer: nothing shows. */
  asset: DriverAsset | null;
  onAsset: (asset: DriverAsset) => void;
  /** A computer use run is going: the driver cannot change under it. */
  running: boolean;
  t: (k: OkfKey) => string;
  configure: (patch: Partial<OkFilowStatus>) => Promise<void>;
  onStatus: (status: OkFilowStatus) => void;
  fail: (message: string) => void;
};

export function ComputerUseSettings({ bridge, status: c, asset, onAsset, running, t, configure, onStatus, fail }: Props) {
  const [busy, setBusy] = useState(false);
  if (!asset) return null;
  return (
    <>
      <label className="okf-row">
        <span>{t("computerUse")}</span>
        <input type="checkbox" checked={c.computerUse === true && !c.offline} disabled={c.offline} onChange={(e) => void configure({ computerUse: e.target.checked })} />
      </label>
      <p className="okf-hint">{t("computerUseHint")}</p>
      {c.computerUse && (asset.available || asset.installed) && <div>
        <label className="okf-row">{t("driverLabel")}
          <select value={c.computerUseDriver ?? "filow"} disabled={busy || running}
            onChange={(e) => void configure({ computerUseDriver: e.target.value === "agent-desktop" ? "agent-desktop" : "filow" })}>
            <option value="filow">Filow</option>
            {asset.installed && <option value="agent-desktop">agent-desktop</option>}
          </select>
        </label>
        <p className="okf-hint">agent-desktop v1.3.1 · Apache-2.0 · {asset.bytes.toLocaleString()} B<br />SHA256 <code style={{ overflowWrap: "anywhere" }}>{asset.sha256}</code></p>
        <button type="button" disabled={busy || running || (!asset.installed && c.offline)} onClick={async () => {
          setBusy(true);
          try {
            const result = await bridge.computerUse?.asset?.(asset.installed ? "remove" : "install");
            if (result) onAsset(result);
            onStatus(await bridge.status());
          } catch (e) { fail(String(e)); } finally { setBusy(false); }
        }}>{t(asset.installed ? "driverRemove" : "driverDownload")}</button>
      </div>}
    </>
  );
}
