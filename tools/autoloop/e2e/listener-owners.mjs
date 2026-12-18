import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export function listenerOwners(web, relay, debug) {
  const script = fileURLToPath(new URL("./listener-owners.ps1", import.meta.url));
  return JSON.parse(execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", script,
    String(web), String(relay), String(debug)], { encoding: "utf8", windowsHide: true, timeout: 30000 }));
}
