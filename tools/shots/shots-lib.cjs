// Named view-state pictures of the built web pages (idea from freefall's `--shot NAME`, MIT:
// github.com/walidboulanouar/freefall). Pure parts: the shot list, the arguments, the sample data and
// the verdict. tools/shots/shots.cjs renders them. Sample data only: never the user's own settings.

const THEMES = Object.freeze(["dark", "light"]);
const LANGS = Object.freeze(["en", "it", "ro", "ru", "ja"]);
const RESERVED_PORTS = Object.freeze([4747, 4748, 11434]);

// A fixed day, so two runs give the same pictures (local time of 2026-12-25 09:00 plus minutes).
const DAY = new Date(2026, 11, 25, 9, 0).getTime();
const min = (m) => DAY + m * 60_000;

const HISTORY = [
  { role: "user", text: "What does this error in the build log mean?" }, { role: "assistant", text: "a" },
  { role: "user", text: "from a phone", source: "phone", device: "p" }, { role: "assistant", text: "b", source: "phone", device: "p" },
  { role: "user", text: "Explain the water cycle step by step, with the clouds, the rain and the rivers that bring the water back to the sea" }, { role: "assistant", text: "c" },
  { role: "user", text: "Where is the export button?" }, { role: "assistant", text: "d" },
];
const SPEED = [
  { at: min(49), kind: "voice", end: "done", stages: { listen: 420, look: 310, think: 1240, reply: 380 }, first: 2350 },
  { at: min(47), kind: "typed", end: "done", stages: { look: 120, think: 4100, reply: 60 }, first: 4280 },
  { at: min(45), kind: "voice", end: "stopped", stages: { listen: 380, look: 290, think: 700 }, first: null },
  { at: min(43), kind: "voice", end: "done", stages: { listen: 350, look: 250, think: 650, reply: 300 }, first: 1550 },
  { at: min(40), kind: "typed", end: "error", stages: { look: 90 }, first: null },
];

/**
 * The shots. `page`: the path on the web server; `ready`: a selector the picture waits for; `storage`:
 * sample localStorage; `open`: selectors of <details> to open; `clip`: the selector to picture, else the page.
 */
const SHOTS = Object.freeze({
  "panel-empty": { page: "/okfilow/panel", ready: "form", storage: {}, height: 900 },
  "panel-recent": { page: "/okfilow/panel", ready: ".okf-recent", storage: { "okfilow.history.v1": HISTORY }, clip: ".okf-recent" },
  "panel-speed": { page: "/okfilow/panel", ready: "details.okf-speed", storage: { "okfilow.history.v1": HISTORY, "okfilow.speed.v1": SPEED }, open: ["details.okf-speed"], clip: "details.okf-speed" },
});

const USAGE = `usage: <repo electron.exe> tools/shots/shots.cjs --out DIR [--shot NAME|all] [--theme dark|light|all] [--lang ${LANGS.join("|")}|all] [--width PX] [--app DIR]
shots: ${Object.keys(SHOTS).join(", ")}`;

/** The arguments, checked; throws a message naming what is wrong. */
function parseArgs(argv) {
  const o = { shots: Object.keys(SHOTS), themes: [...THEMES], langs: ["en"], width: 420, out: null, app: null };
  const take = (i) => { if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) throw new Error(`${argv[i]} needs a value\n${USAGE}`); return argv[i + 1]; };
  const pick = (v, all, what) => {
    if (v === "all") return [...all];
    const list = v.split(",");
    const bad = list.filter((x) => !all.includes(x));
    if (bad.length) throw new Error(`unknown ${what}: ${bad.join(", ")} (known: ${all.join(", ")})`);
    return list;
  };
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    if (k === "--shot") o.shots = pick(take(i), Object.keys(SHOTS), "shot");
    else if (k === "--theme") o.themes = pick(take(i), THEMES, "theme");
    else if (k === "--lang") o.langs = pick(take(i), LANGS, "language");
    else if (k === "--width") {
      const w = Number(take(i));
      if (!Number.isInteger(w) || w < 320 || w > 1920) throw new Error("--width must be a whole number from 320 to 1920");
      o.width = w;
    } else if (k === "--out") o.out = take(i);
    else if (k === "--app") o.app = take(i);
    else throw new Error(`unknown option ${k}\n${USAGE}`);
  }
  if (!o.out) throw new Error(`--out is required\n${USAGE}`);
  return o;
}

/** The picture's file name, without extension. */
const shotFile = (name, theme, lang, width) => `${name}-${theme}-${lang}-${width}`;

/** The localStorage a shot starts with: its sample data plus the language and the theme, as strings. */
function seedStorage(name, theme, lang) {
  const s = SHOTS[name];
  if (!s) throw new Error(`unknown shot ${name}`);
  const out = { "prefs:lang": lang, "prefs:theme": theme };
  for (const [k, v] of Object.entries(s.storage)) out[k] = JSON.stringify(v);
  return out;
}

/**
 * A stand-in for the desktop shell's bridge (window.okFilow): settings answer with a fixed status, lists are
 * empty, listeners do nothing, every other call resolves to undefined. Nothing reaches a real shell.
 */
const BRIDGE_STUB = `(() => {
  const deep = (name) => new Proxy(function () {}, {
    get: (t, k) => (k === "then" || typeof k === "symbol" ? undefined : deep(name + "." + String(k))),
    apply: (t, _, a) => (/[.]on[A-Z]/.test(name) ? () => {} : Promise.resolve(/list|status/i.test(name) ? [] : undefined)),
  });
  const ST = { hotkey: "ctrl+alt", hotkeys: ["ctrl+alt", "ctrl+shift"], seeScreen: "off", typedVoice: false, provider: "local", onboarded: true, showAlways: false, voice: "off", hook: "keys" };
  window.okFilow = new Proxy({
    status: async () => ST, configure: async () => ST,
    sessionUrl: "", accessPassword: undefined, whenStarted: undefined,
    capture: async () => ({ images: [], screens: [], displays: [], marked: [], selected: "" }),
    wakeAction: undefined, outbound: undefined, computerUse: undefined,
  }, { get: (obj, k) => (k in obj ? obj[k] : k === "then" || typeof k === "symbol" ? undefined : k.startsWith("on") ? () => () => {} : deep(k)) });
})();`;

/**
 * Pure: what a rendered shot shows is wrong, as short messages (empty: fine).
 * `seen`: { errors: page errors, wide: page wider than the window, tall: box taller than the window, clipped: texts cut off, outside: rows outside the clip box }.
 */
function verdict(seen) {
  const bad = [];
  for (const e of seen.errors || []) bad.push(`page error: ${String(e).slice(0, 160)}`);
  if (seen.wide) bad.push("the page is wider than the window");
  if (seen.tall) bad.push("the box is taller than the window: the picture is cut short");
  if (seen.clipped?.length) bad.push(`text cut off: ${seen.clipped.slice(0, 3).join(" | ")}`);
  if (seen.outside?.length) bad.push(`outside the box: ${seen.outside.slice(0, 3).join(" | ")}`);
  return bad;
}

module.exports = { THEMES, LANGS, RESERVED_PORTS, SHOTS, USAGE, parseArgs, shotFile, seedStorage, BRIDGE_STUB, verdict };
