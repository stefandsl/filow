/* global window */
// Runs in each shot's page before its own scripts (contextIsolation off, this window only): the stand-in
// bridge and the shot's sample localStorage, handed over by shots.cjs through the window's arguments.
const arg = process.argv.find((a) => a.startsWith("--shots-seed="));
const seed = arg ? JSON.parse(Buffer.from(arg.slice("--shots-seed=".length), "base64").toString("utf8")) : {};
const { BRIDGE_STUB } = require("./shots-lib.cjs");
window.localStorage.clear();
for (const [k, v] of Object.entries(seed)) window.localStorage.setItem(k, v);
// a fixed string from shots-lib.cjs, never page or user text
(0, eval)(BRIDGE_STUB);
