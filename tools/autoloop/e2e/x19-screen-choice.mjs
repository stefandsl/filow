// node tools/autoloop/e2e/x19-screen-choice.mjs <QA Filow.exe> <private output directory>
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { connect, waitFor, ROOT } from "../../whiteboard/qa-dev.mjs";
import { startFakeModel } from "../../whiteboard/fake-model.mjs";
import { spawnTestApp } from "./test-launch.cjs";
import { stopTree } from "./launch.mjs";

const [, , exe, output] = process.argv;
assert.ok(exe && fs.existsSync(exe) && output);
const root = fs.mkdtempSync(path.join(path.resolve(output), "screen-choice-"));
const profile = path.join(root, "profile");
const env = { ...process.env, FILOW_USER_DATA_DIR: profile, FILOW_PORT: "51415", FILOW_SESSION_PORT: "51416",
  FILOW_HTTPS_PORT: "51417", FILOW_QA_HARDWARE: "ramGb=8,cores=2,gpu=none",
  FILOW_QA_NO_GLOBAL_INPUT: "1", FILOW_QA_HEADLESS: "1", FILOW_OKF_QA_SCREEN: root,
  OLLAMA_URL: "http://127.0.0.1:51418", OLLAMA_MODELS: path.join(root, "models"),
  TEMP: root, TMP: root, USERPROFILE: root, HOME: root, APPDATA: path.join(root, "AppData/Roaming"),
  LOCALAPPDATA: path.join(root, "AppData/Local"), FILOW_SPLASH_MIN_MS: "0" };
for (const dir of [env.APPDATA, env.LOCALAPPDATA, path.join(root, "Documents"), path.join(root, "Desktop")]) fs.mkdirSync(dir, { recursive: true });
for (const key of Object.keys(env)) if (/API_KEY|^BUDDY_LOCAL_MODEL$/.test(key)) delete env[key];
fs.copyFileSync(path.join(ROOT, "apps/desktop/build/icon.png"), path.join(root, "001.png"));
const router = await startFakeModel(51418);
const app = spawnTestApp(exe, ["--remote-debugging-port=51419", "--lang=en-US"], { env, stdio: "ignore", windowsHide: true });
async function page(urlPart) {
  const found = await waitFor(async () => (await (await fetch("http://127.0.0.1:51419/json")).json())
    .find(target => target.type === "page" && target.url.includes(urlPart)), 90000);
  assert.ok(found, "missing target " + urlPart);
  return connect(found);
}
try {
  const welcome = await page("welcome.html");
  assert.ok(await waitFor(() => welcome.evaluate("document.querySelector('#start') && !document.querySelector('#start').disabled && window.filowWelcome"), 15000));
  for (const step of ["language", "intro", "mic"]) {
    assert.ok(await waitFor(() => welcome.evaluate(`!!document.querySelector('[data-step="${step}"]:not([hidden])')`), 10000), step);
    await welcome.evaluate("document.querySelector('#start').click()");
  }
  assert.ok(await waitFor(() => welcome.evaluate("document.querySelector('#screen-routes').getBoundingClientRect().height > 0"), 15000));
  assert.deepEqual(await welcome.evaluate("Array.from(document.querySelectorAll('#screen-routes input')).map(r => [r.value,r.checked,r.disabled])"),
    [["local", true, false], ["freellm", false, false]]);
  const copy = await welcome.evaluate("document.querySelector('#screen-routes').innerText");
  assert.match(copy, /23/);
  assert.match(copy, /FreeLLMAPI/);
  for (const theme of ["light", "dark"]) {
    const updated = await welcome.evaluate(`window.filowWelcome.updatePreferences({ theme: "${theme}" })`);
    assert.equal(updated.state.resolvedTheme, theme);
    await welcome.evaluate("document.querySelector('#screen-routes').scrollIntoView({block:'center'})");
    const capture = await welcome.call("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(root, theme + ".png"), Buffer.from(capture.result.data, "base64"));
  }
  // Defer downloads: the mock local endpoint is already serving requests.
  await welcome.evaluate("document.querySelector('[name=screen-route][value=local]').click(); setTimeout(() => document.querySelector('#secondary').click(), 0); true");
  welcome.close();
  const panel = await page("/okfilow/panel");
  assert.ok(await waitFor(() => panel.evaluate("!!document.querySelector('.okf-type input')"), 20000));
  const state = await panel.evaluate("window.okFilow.status()");
  assert.equal(state.provider, "local");
  assert.equal(state.seeScreen, "on");
  async function ask(text) {
    await panel.evaluate("document.querySelector('.okf-type input').focus()");
    await panel.call("Input.insertText", { text });
    await panel.evaluate("document.querySelector('.okf-type').requestSubmit()");
  }
  await ask("Where is the Save button?");
  assert.ok(await waitFor(async () => router.seen.find(call => call.url === "/api/chat" && call.hasImage && call.user.includes("Save button")), 30000),
    "screen question with image did not reach local Ollama");

  // Return to an existing user's automatic, words-only setting, then ask again.
  await panel.evaluate('localStorage.setItem("prefs:setup", "standard"); window.okFilow.configure({seeScreen:"auto"})');
  await ask("Where is the Tools menu?");
  assert.ok(await waitFor(async () => router.seen.find(call => call.hasImage && call.user.includes("Tools menu")), 20000));
  await panel.evaluate('localStorage.setItem("prefs:setup", "lite")');
  await ask("Where is the Print button?");
  const card = '[role="dialog"][aria-labelledby="screen-route-question"]';
  assert.ok(await waitFor(() => panel.evaluate(`document.querySelector('${card}')?.innerText.includes("FreeLLMAPI")`), 15000), "missing recovery choice");
  assert.ok(!router.seen.some(call => call.user.includes("Print button")));
  await panel.evaluate(`document.querySelector('${card} button:nth-of-type(2)').click()`);
  assert.ok(await waitFor(() => panel.evaluate('document.querySelector(".okf-notice[role=alertdialog]")?.innerText.includes("FreeLLMAPI")'), 15000),
    "choosing FreeLLMAPI should open its consent notice");
  panel.close();
  console.log("PASS: empty profile, both choices, recommended local route, screen question received with image, words-only recovery, FreeLLMAPI consent");
} finally {
  if (app.pid && app.exitCode === null) await stopTree(app.pid);
  await router.stop();
}
