// The welcome's "speech setup" step (docs/welcome/ONBOARDING-V2.md): the hardware recommendation and what is
// already installed in, the plain offer the step shows out. It replaces the first-start native dialog, which
// opened behind the splash and listed five model names. Track T2 (setup profiles) fills `profile`; the shape
// of the offer stays the same.

const { MODEL: CLEANUP_FILE, SETUP_ID: CLEANUP_MODEL } = require("./s1-runtime");

/** Models a take cannot start without: the speech model and a local decision model. */
const TAKE_MODELS = new Set(["nemotron-streaming", "clef-flash", "clef"]);

/** Ollama /api/tags to bare model names ("clef-flash:latest" -> "clef-flash"). */
function installedModels(tags) {
  const list = tags && Array.isArray(tags.models) ? tags.models : [];
  return list.map((m) => String(m && m.name || "").replace(/:latest$/, "")).filter(Boolean);
}

/**
 * What is installed right now; never throws (Ollama down = not running, nothing pulled). browserCache:
 * whether the app's page cache holds anything at all (the Whisper models live there; the main process
 * cannot look inside it, but an empty cache means they are certainly missing).
 */
async function probeSetup({ fetchJson, sherpaReady, browserCache = () => true, diskModels = () => [], cleanupReady = () => false }) {
  const tags = await Promise.resolve().then(fetchJson).catch(() => null);
  let sherpa, cache, cleanup, onDisk = [];
  try { cleanup = Boolean(cleanupReady()); } catch { cleanup = false; }
  try { sherpa = Boolean(sherpaReady()); } catch { sherpa = false; }
  try { cache = Boolean(browserCache()); } catch { cache = true; }
  // Ollama installed but not running: its models are still on disk (ollamaDiskModels), not to download again.
  if (tags === null) try { onDisk = installedModels({ models: diskModels().map((name) => ({ name })) }); } catch { onDisk = []; }
  return { sherpa, ollamaRunning: tags !== null, ollamaModels: tags !== null ? installedModels(tags) : onDisk, browserCache: cache, cleanup };
}

/**
 * Model names in an Ollama models folder (manifests/registry.ollama.ai/<namespace>/<name>/<tag>), as
 * `ollama list` names them ("clef-flash:latest", "gemma4:e4b", "<user>/<name>:<tag>"). readdir: fs.readdirSync.
 */
function ollamaDiskModels(modelsDir, readdir, join) {
  const root = join(modelsDir, "manifests", "registry.ollama.ai");
  const out = [];
  for (const ns of readdir(root)) {
    for (const name of readdir(join(root, ns))) {
      for (const tag of readdir(join(root, ns, name))) out.push(`${ns === "library" ? "" : `${ns}/`}${name}:${tag}`);
    }
  }
  return out;
}

/**
 * S1-mini by Superwhisper (cleans up English dictation) joins every recommendation, whatever the setup
 * tier, when this build has its runtime and the file is not on this computer yet. cleanup: s1-runtime.js
 * status() ({ runtime, model }).
 */
function withCleanup(rec, cleanup, catalog) {
  if (!cleanup || !cleanup.runtime || cleanup.model || !catalog[CLEANUP_MODEL] || rec.models.includes(CLEANUP_MODEL)) return rec;
  return { ...rec, models: [...rec.models, CLEANUP_MODEL], downloadGb: Math.round((rec.downloadGb + catalog[CLEANUP_MODEL].dl) * 10) / 10 };
}

/** true, false, or null when it cannot be known here (a browser model with a non-empty page cache). */
function isInstalled(name, catalog, installed) {
  if (name === "nemotron-streaming") return installed.sherpa;
  if (name === CLEANUP_MODEL) return installed.cleanup === true;
  if (catalog[name] && catalog[name].ollama) return installed.ollamaModels.some((m) => String(m).replace(/:latest$/, "") === name);
  return installed.browserCache === false ? false : null;
}

/** Recommended models not known to be installed (unknown ones included: the settings page skips what it finds). */
function toInstall(rec, catalog, installed) {
  return rec.models.filter((n) => isInstalled(n, catalog, installed) !== true);
}

/**
 * hw: { ramGb, platform }, rec: { models, ollama } from the recommendation, catalog: sizes and labels,
 * installed: probeSetup(), online: network up. The installer never picks models: this offer is the
 * only place a new install is asked.
 */
function setupOffer({ hw, rec, catalog, installed, online, profile = null }) {
  const missing = toInstall(rec, catalog, installed);
  // The size counts only what is known to be missing: a Whisper model that may already be cached is not added.
  const known = missing.filter((n) => isInstalled(n, catalog, installed) === false);
  const downloadGb = Math.round(known.reduce((s, n) => s + (catalog[n] ? catalog[n].dl : 0), 0) * 10) / 10;
  return {
    // Lite installs the Balanced picture model in words-only mode when it fits.
    // docs/gauntlet/BASELINE.md, P3: CPU-only lfm3-vl took 6 s warm plus 16.2 s for a cold load.
    // Smaller core counts were not benchmarked. Never extrapolate this measurement to them.
    measuredCpu: hw.cores === 32 && /\bi9-13900KF\b/i.test(hw.cpu || "") && hw.gpuKind === "none",
    screenChoice: rec.profile === "lite" && rec.models.includes("lfm3-vl"),
    ask: rec.models.length > 0,
    // ready: a first take needs nothing more. The rest of the recommendation (slides, screen helper) is
    // still offered, as an optional download of downloadGb (review T3 finding 4).
    ready: !missing.some((n) => TAKE_MODELS.has(n)),
    downloadGb,
    needsOllama: Boolean(rec.ollama) && !installed.ollamaRunning && missing.some((n) => catalog[n] && catalog[n].ollama),
    models: rec.models.slice(),
    device: hw.platform === "darwin" ? "mac" : "pc",
    ramGb: hw.ramGb,
    online: Boolean(online),
    profile,
    // The step shows it as its own ticked line with the real size; unticked, its share leaves the total.
    cleanup: known.includes(CLEANUP_MODEL) ? { id: CLEANUP_MODEL, bytes: CLEANUP_FILE.bytes, gb: catalog[CLEANUP_MODEL].dl } : null,
  };
}

/**
 * The step's answer as main() expects install choices: null = download nothing now. Only what is not
 * known to be installed; the step offers a download only when that has a size (offer.downloadGb > 0).
 */
function setupChoice(offer, rec, accept, catalog, installed, cleanup = true) {
  if (!accept || !offer.online || !(offer.downloadGb > 0)) return null;
  // cleanup: the step's "S1-mini by Superwhisper" line, ticked unless the user unticked it.
  const models = toInstall(rec, catalog, installed).filter((n) => cleanup || n !== CLEANUP_MODEL);
  if (!models.length) return null;
  return { models, ollama: Boolean(rec.ollama) && models.some((n) => catalog[n] && catalog[n].ollama) };
}

/**
 * The welcome's answer as saved in settings.json (review T3 finding 8: quitting between the welcome and
 * the server check must not bring the native question back). Read back only in its exact shape, with
 * model names from the catalog; anything else = no saved answer.
 */
function savedSetupAnswer(saved, catalog) {
  if (!saved || typeof saved !== "object" || !("choice" in saved)) return null;
  const c = saved.choice;
  if (c === null) return { choice: null };
  if (!c || typeof c !== "object" || !Array.isArray(c.models) || typeof c.ollama !== "boolean") return null;
  if (!c.models.length || !c.models.every((n) => typeof n === "string" && Object.prototype.hasOwnProperty.call(catalog, n))) return null;
  return { choice: { models: [...c.models], ollama: c.ollama } };
}

/**
 * The offer needs a hardware scan that can take seconds on a slow PC (and, while it is synchronous, holds
 * the main process). So it is never computed before the welcome window is on screen: get() before open()
 * waits, and the scan starts one turn after open(), once the show has gone out. Computed once; a failed
 * scan is not kept, so the next get() tries again.
 */
function createOfferGate(compute, defer = (fn) => setTimeout(fn, 0)) {
  let opened;
  const shown = new Promise((resolve) => { opened = resolve; });
  let pending = null;
  return {
    open() { opened(); },
    get() {
      if (!pending) {
        pending = shown.then(() => new Promise((resolve) => defer(resolve))).then(compute);
        pending.catch(() => { pending = null; });
      }
      return pending;
    },
  };
}

module.exports = { TAKE_MODELS, CLEANUP_MODEL, installedModels, probeSetup, ollamaDiskModels, withCleanup, setupOffer, setupChoice, savedSetupAnswer, createOfferGate };
