// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OkFilowJob, OkFilowStatus } from "@/lib/buddy/bridge";
import { okfText } from "@/lib/buddy/text";
import { AgentJobs } from "./agent-jobs";
import { ComputerUseSettings, type DriverAsset } from "./computer-use-settings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const t = okfText("en");
let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });
const mount = (node: React.ReactNode) => {
  if (root) { act(() => root!.unmount()); host?.remove(); }
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
};
const buttons = () => [...host!.querySelectorAll("button")];
const button = (label: string) => buttons().find((b) => b.textContent === label)!;

const job = (id: string, status: OkFilowJob["status"], more: Partial<OkFilowJob> = {}): OkFilowJob => ({
  id, title: `Job ${id}`, task: "t", cli: "codex", dir: `D:/jobs/${id}`, status, startedAt: "2026-12-27T10:00:00Z", summary: "", artifacts: [], ...more,
});

describe("AgentJobs", () => {
  it("says how to start one when there is none", () => {
    mount(<AgentJobs jobs={[]} agents={{ open: vi.fn(), stop: vi.fn(), remove: vi.fn() }} onJobs={vi.fn()} t={t} />);
    expect(host!.querySelector("h2")!.textContent).toBe(t("agentsTitle"));
    expect(host!.querySelector(".okf-hint")!.textContent).toBe(t("agentsHint"));
  });

  it("shows the six newest, each state in words, and Stop only while it runs", async () => {
    const jobs = ["running", "done", "failed", "stopped", "done", "done", "done"].map((s, i) => job(String(i), s as OkFilowJob["status"]));
    const after = [job("0", "stopped")];
    const agents = { open: vi.fn(async () => ""), stop: vi.fn(async () => after), remove: vi.fn(async () => [] as OkFilowJob[]) };
    const onJobs = vi.fn();
    mount(<AgentJobs jobs={jobs} agents={agents} onJobs={onJobs} t={t} />);
    expect(host!.querySelectorAll("article")).toHaveLength(6);
    expect([...host!.querySelectorAll(".okf-chip")].slice(0, 4).map((c) => c.textContent))
      .toEqual([t("agentRunning"), t("agentDoneLabel"), t("agentFailedLabel"), t("agentStoppedLabel")]);
    expect(host!.querySelector("article")!.className).toBe("okf-job okf-job--running");
    expect(buttons().filter((b) => b.textContent === t("agentStop"))).toHaveLength(1);
    expect(buttons().filter((b) => b.textContent === t("agentRemove"))).toHaveLength(5);
    await act(async () => { button(t("agentStop")).click(); });
    expect(agents.stop).toHaveBeenCalledWith("0");
    expect(onJobs).toHaveBeenCalledWith(after);
  });

  it("opens the first result and the folder, and shows the summary", () => {
    const agents = { open: vi.fn(async () => ""), stop: vi.fn(), remove: vi.fn() };
    mount(<AgentJobs jobs={[job("a", "done", { summary: "Wrote two files", artifacts: ["D:/jobs/a/out.md", "D:/jobs/a/b.md"] })]} agents={agents} onJobs={vi.fn()} t={t} />);
    expect(host!.querySelector("article p")!.textContent).toBe("Wrote two files");
    act(() => button(t("agentOpen")).click());
    act(() => button(t("agentFolder")).click());
    expect(agents.open.mock.calls).toEqual([["D:/jobs/a/out.md"], ["D:/jobs/a"]]);
  });

  it("Remove removes that job and keeps the list the desktop app sends back", async () => {
    const agents = { open: vi.fn(), stop: vi.fn(), remove: vi.fn(async () => [] as OkFilowJob[]) };
    const onJobs = vi.fn();
    mount(<AgentJobs jobs={[job("x", "done")]} agents={agents} onJobs={onJobs} t={t} />);
    await act(async () => { button(t("agentRemove")).click(); });
    expect(agents.remove).toHaveBeenCalledWith("x");
    expect(agents.stop).not.toHaveBeenCalled();
    expect(onJobs).toHaveBeenCalledWith([]);
  });

  it("has no Open without a result", () => {
    mount(<AgentJobs jobs={[job("a", "failed")]} agents={{ open: vi.fn(), stop: vi.fn(), remove: vi.fn() }} onJobs={vi.fn()} t={t} />);
    expect(buttons().map((b) => b.textContent)).toEqual([t("agentFolder"), t("agentRemove")]);
  });
});

describe("ComputerUseSettings", () => {
  const status = (more: Partial<OkFilowStatus> = {}) => ({ computerUse: true, offline: false, computerUseDriver: "filow", ...more }) as OkFilowStatus;
  const asset = (more: Partial<DriverAsset> = {}): DriverAsset => ({ available: true, installed: false, bytes: 1234567, sha256: "ab".repeat(32), ...more });
  const show = (props: Partial<React.ComponentProps<typeof ComputerUseSettings>> = {}) => {
    const all = {
      bridge: { computerUse: { asset: vi.fn(async () => asset({ installed: true })) } as never, status: vi.fn(async () => status({ computerUseDriver: "agent-desktop" })) },
      status: status(), asset: asset(), onAsset: vi.fn(), running: false, t, configure: vi.fn(async () => {}), onStatus: vi.fn(), fail: vi.fn(),
      ...props,
    };
    mount(<ComputerUseSettings {...all} />);
    return all;
  };
  const box = () => host!.querySelector<HTMLInputElement>("input[type=checkbox]")!;
  const select = () => host!.querySelector<HTMLSelectElement>("select");

  it("shows nothing before the desktop app has answered", () => {
    show({ asset: null });
    expect(host!.innerHTML).toBe("");
  });

  it("the switch is off and locked in Offline mode, and turns computer use on or off", () => {
    const p = show({ status: status({ offline: true }) });
    expect(box().checked).toBe(false);
    expect(box().disabled).toBe(true);
    const q = show({ status: status({ computerUse: false }) });
    expect(box().checked).toBe(false);
    act(() => box().click());
    expect(q.configure).toHaveBeenCalledWith({ computerUse: true });
    expect(p.configure).not.toHaveBeenCalled();
  });

  it("offers agent-desktop only once it is on this PC", () => {
    show();
    expect([...select()!.options].map((o) => o.value)).toEqual(["filow"]);
    expect(host!.textContent).toContain(`${(1234567).toLocaleString()} B`);
    show({ asset: asset({ installed: true }) });
    expect([...select()!.options].map((o) => o.value)).toEqual(["filow", "agent-desktop"]);
    expect(button(t("driverRemove"))).toBeTruthy();
  });

  it("no driver row while computer use is off, or when the build has no file to offer", () => {
    show({ status: status({ computerUse: false }) });
    expect(select()).toBeNull();
    show({ asset: asset({ available: false, installed: false }) });
    expect(select()).toBeNull();
  });

  it("Download installs, keeps the new file state and status, and is locked while it works", async () => {
    let finish!: (v: DriverAsset) => void;
    const assetOp = vi.fn(() => new Promise<DriverAsset>((r) => { finish = r; }));
    const p = show({ bridge: { computerUse: { asset: assetOp } as never, status: vi.fn(async () => status({ computerUseDriver: "agent-desktop" })) } });
    act(() => button(t("driverDownload")).click());
    expect(assetOp).toHaveBeenCalledWith("install");
    expect(button(t("driverDownload")).disabled).toBe(true);
    expect(select()!.disabled).toBe(true);
    await act(async () => { finish(asset({ installed: true })); });
    expect(p.onAsset).toHaveBeenCalledWith(asset({ installed: true }));
    expect(p.onStatus).toHaveBeenCalledWith(status({ computerUseDriver: "agent-desktop" }));
    expect(button(t("driverDownload")).disabled).toBe(false);
  });

  it("a failed download is reported and unlocks the button", async () => {
    const p = show({ bridge: { computerUse: { asset: vi.fn(async () => { throw new Error("net down"); }) } as never, status: vi.fn() } });
    await act(async () => { button(t("driverDownload")).click(); });
    expect(p.fail).toHaveBeenCalledWith("Error: net down");
    expect(button(t("driverDownload")).disabled).toBe(false);
  });

  it("choosing agent-desktop saves it", () => {
    const p = show({ asset: asset({ installed: true }) });
    const pick = (value: string) => act(() => {
      const s = select()!;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(s, value);
      s.dispatchEvent(new Event("change", { bubbles: true }));
    });
    pick("agent-desktop");
    expect(p.configure).toHaveBeenLastCalledWith({ computerUseDriver: "agent-desktop" });
  });

  it("Remove works offline and removes the file", async () => {
    const assetOp = vi.fn(async () => asset({ installed: false }));
    const p = show({ status: status({ offline: true }), asset: asset({ installed: true }), bridge: { computerUse: { asset: assetOp } as never, status: vi.fn(async () => status()) } });
    expect(button(t("driverRemove")).disabled).toBe(false);
    await act(async () => { button(t("driverRemove")).click(); });
    expect(assetOp).toHaveBeenCalledWith("remove");
    expect(p.onAsset).toHaveBeenCalledWith(asset({ installed: false }));
  });

  it("an empty answer from the desktop app keeps the file state", async () => {
    const p = show({ bridge: { computerUse: { asset: vi.fn(async () => null) } as never, status: vi.fn(async () => status()) } });
    await act(async () => { button(t("driverDownload")).click(); });
    expect(p.onAsset).not.toHaveBeenCalled();
    expect(p.onStatus).toHaveBeenCalled();
  });

  it("the driver cannot change during a run, and Download is locked offline", () => {
    show({ running: true });
    expect(select()!.disabled).toBe(true);
    expect(button(t("driverDownload")).disabled).toBe(true);
    show({ status: status({ offline: true }) });
    expect(button(t("driverDownload")).disabled).toBe(true);
  });
});
