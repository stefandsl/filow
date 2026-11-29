import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { t, type MachineInfo, type SetupPreference } from "@filow/core";
import { LangProvider } from "@filow/ui";
import { SetupProgressView } from "./SetupDownloadBar";
import { SetupPicker } from "@/app/settings/local/SetupPicker";

// Review T2 finding 8: the setup picker had no test
const render = (hardware: MachineInfo, preference: SetupPreference = "auto", installed = { ollama: [] as string[], sherpa: false }, gpuName = "") =>
  renderToStaticMarkup(
    <LangProvider lang="en">
      <SetupPicker hardware={hardware} gpuName={gpuName} preference={preference} onChange={() => {}} installed={installed} onGet={() => {}} />
    </LangProvider>,
  );
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ");

const oldLaptop: MachineInfo = { ramGb: 8, cores: 4, gpu: { kind: "none", vramGb: null }, freeDiskGb: 40 };
const rtx8: MachineInfo = { ramGb: 32, cores: 16, gpu: { kind: "discrete", vramGb: 8 }, freeDiskGb: 400 };
const rtx16: MachineInfo = { ramGb: 32, cores: 16, gpu: { kind: "discrete", vramGb: 16 }, freeDiskGb: 400 };

describe("SetupPicker", () => {
  it.each(["en", "it", "ru", "ro", "ja"] as const)("localizes setup failures, percentages and realistic remaining time in %s", lang => {
    const state = { name: "s1-mini", loaded: 1000, total: 2000, seconds: 7200, percent: 50 };
    const view = (changes = {}) => plain(renderToStaticMarkup(<SetupProgressView lang={lang} state={{ ...state, ...changes }} />));
    expect(view()).toContain(t("settings.stop", lang));
    expect(view({ failed: true, name: "nemotron-streaming" })).toContain(t("catalog.nemotron-streaming", lang));
    expect(view({ failed: true, name: "ollama-installer" })).not.toContain("ollama-installer");
    expect(view()).toContain(new Intl.NumberFormat(lang, { style: "unit", unit: "hour" }).format(2).replace(/\s+/g, " "));
    expect(view()).toContain(new Intl.NumberFormat(lang, { style: "percent" }).format(.5).replace(/\s+/g, " "));
    expect(view({ seconds: 2348474 })).not.toContain("2348474");
    expect(view({ failed: true, errorKey: "speech.verifyFailed", name: "nemotron-streaming" })).toContain(t("speech.verifyFailed", lang));
    expect(view({ failed: true })).toContain("S1-mini");
    const oldRuntime = view({ failed: true, runtime: { state: "error", code: "runtime_old" } });
    expect(oldRuntime).toContain("ollama.com/download");
    expect(oldRuntime).toContain("S1-mini");
  });

  it("one native radio group (arrow keys, a named group), Automatic names what it picks", () => {
    const html = render(oldLaptop);
    expect(html.match(/type="radio"/g)).toHaveLength(4);
    expect(html).toContain("<fieldset");
    expect(html).toContain(`<legend class="sr-only">${t("setup.groupLabel", "en")}</legend>`);
    expect(html.match(/aria-describedby="/g)).toHaveLength(4);
    expect(plain(html)).toContain(t("setup.autoIs", "en", { name: t("setup.lite", "en") }));
    expect(html).toMatch(/<input type="radio"[^>]*value="auto" checked=""|<input type="radio"[^>]*checked=""[^>]*value="auto"/);
  });

  it("displays the active queue total including its installer when the next tier has a different size", () => {
    const html = renderToStaticMarkup(<LangProvider lang="en">
      <SetupPicker hardware={oldLaptop} preference="lite" gpuName="" onChange={() => {}} installed={{ ollama: [], sherpa: false }}
        busy activeBytes={7025282797} onGet={() => {}} />
    </LangProvider>);
    expect(html).toContain('data-setup-bytes="7025282797"');
    expect(plain(html)).toContain("Total download: 7 GB");
    expect(html).toMatch(/class="btn primary" disabled/);
  });

  it("keeps the speech installation error and Retry at the setup download button", () => {
    const error = t("speech.installFailed", "it");
    const html = renderToStaticMarkup(
      <LangProvider lang="it">
        <SetupPicker hardware={oldLaptop} gpuName="" preference="auto" installed={{ ollama: [], sherpa: false }}
          onChange={() => {}} onGet={() => {}} speechError={error} onRetrySpeech={() => {}} />
      </LangProvider>,
    );
    expect(plain(html)).toContain(error);
    expect(html).toContain(`>${t("setup.get", "it")}</button>`);
    expect(html).toContain(`>${t("easy.retry", "it")}</button>`);
  });

  it("a pinned choice is the checked one, and a heavier one says it may be slow", () => {
    const html = plain(render(oldLaptop, "advanced"));
    expect(render(oldLaptop, "advanced")).toMatch(/<input type="radio"[^>]*value="advanced" checked=""|<input type="radio"[^>]*checked=""[^>]*value="advanced"/);
    expect(html).toContain(t("setup.heavier", "en", { name: t("setup.lite", "en") }));
  });

  it("Best quality on an 8 GB card says screen answers can take minutes; from 12 GB, about a second", () => {
    expect(plain(render(rtx8))).toContain(t("setup.advanced.descShared", "en"));
    expect(plain(render(rtx8))).not.toContain(t("setup.advanced.desc", "en"));
    expect(plain(render(rtx16))).toContain(t("setup.advanced.desc", "en"));
  });

  it("lists the downloads in plain words, never model names", () => {
    const html = plain(render(rtx16, "auto", { ollama: [], sherpa: false }));
    expect(html).toContain(t("setup.model.clef-flash", "en"));
    expect(html).not.toMatch(/Clef Flash|qwen|lfm|nemotron/i);
    expect(plain(render(rtx16, "auto", { ollama: ["clef-flash:latest", "qwen3-vl:2b"], sherpa: true }))).toContain(t("setup.ready", "en"));
  });

  it("too little free disk: says how much Best quality needs, and that OK Filow's answers do not fit", () => {
    const html = plain(render({ ...rtx16, freeDiskGb: 5 }));
    expect(html).toContain(t("setup.why.low-disk", "en", { disk: 5, need: 17 }));
    expect(html).toContain(t("setup.screen.noDisk", "en"));
    expect(plain(render({ ...rtx16, freeDiskGb: 50 }))).not.toContain(t("setup.screen.noDisk", "en"));
  });

  it("an old laptop under 6 GB is told OK Filow has no local answers here", () => {
    expect(plain(render({ ...oldLaptop, ramGb: 4, cores: 2 }))).toContain(t("setup.lite.descNone", "en"));
  });

  it("every setup lists the model that writes and translates scripts on this PC, with its size, until it is installed", () => {
    for (const p of ["lite", "standard", "advanced"] as const) {
      expect(plain(render(oldLaptop, p)), p).toContain(t("setup.scriptNeeds", "en", { list: t("setup.model.gemma4:e2b", "en"), gb: 4.3 }));
      expect(plain(render(oldLaptop, p, { ollama: ["gemma4:e2b"], sherpa: false })), p).not.toContain("translate scripts");
    }
    // 32 GB: the better one; the small one counts when it is the one already there
    expect(plain(render(rtx16))).toContain(t("setup.scriptNeeds", "en", { list: t("setup.model.gemma4:e4b", "en"), gb: 6.1 }));
    expect(plain(render(rtx16, "auto", { ollama: ["gemma4:e2b"], sherpa: true }))).not.toContain("translate scripts");
  });

  it("S1-mini by Superwhisper is offered ticked on every tier, with its real size, and only while it is missing", () => {
    const withCleanup = (hardware: MachineInfo, cleanup: { runtime: boolean; model: boolean; downloading: boolean; pct: number } | null, installed = { ollama: [] as string[], sherpa: false }) =>
      renderToStaticMarkup(
        <LangProvider lang="en">
          <SetupPicker hardware={hardware} gpuName="" preference="auto" onChange={() => {}} installed={installed} onGet={() => {}} cleanup={cleanup} />
        </LangProvider>,
      );
    const missing = { runtime: true, model: false, downloading: false, pct: 0 };
    for (const pc of [oldLaptop, rtx8, rtx16]) {
      const html = withCleanup(pc, missing);
      expect(html).toMatch(/data-cleanup-model="offered"><input type="checkbox" checked=""/);
      expect(plain(html)).toContain(t("setup.cleanup", "en", { size: "484 MB" }));
    }
    expect(t("setup.cleanup", "en", { size: "484 MB" })).toContain("S1-mini by Superwhisper");
    // nothing else missing: the download button is still there for it
    const all = { ollama: ["clef-flash", "lfm3-vl", "qwen3-vl:2b", "gemma4:e2b", "gemma4:e4b"], sherpa: true };
    expect(plain(withCleanup(rtx16, missing, all))).toContain(t("setup.get", "en"));
    expect(plain(withCleanup(rtx16, { ...missing, model: true }, all))).not.toContain(t("setup.get", "en"));
    // on this computer already, no runtime in this build, or the browser: no line
    expect(withCleanup(oldLaptop, { ...missing, model: true })).not.toContain("data-cleanup-model");
    expect(withCleanup(oldLaptop, { ...missing, runtime: false })).not.toContain("data-cleanup-model");
    expect(withCleanup(oldLaptop, null)).not.toContain("data-cleanup-model");
    // while it downloads: the progress, no tick
    const running = withCleanup(oldLaptop, { ...missing, downloading: true, pct: 37 });
    expect(plain(running)).toContain(t("setup.cleanupGetting", "en", { pct: 37 }));
    expect(running).not.toContain('data-cleanup-model="offered"');
  });

  it("a PC that cannot hold that model is told so, and why", () => {
    expect(plain(render({ ...oldLaptop, ramGb: 6 }))).toContain(t("setup.scriptNoMemory", "en", { ram: 8 }));
    expect(plain(render({ ...oldLaptop, freeDiskGb: 6 }))).toContain(t("setup.scriptNoDisk", "en"));
  });
});
