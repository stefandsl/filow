// Where the per-task choices and the user's servers are kept: model-roles.json next to the script in
// the app's profile folder (the desktop app sets FILOW_SCRIPT to <profile>/script.md). The desktop's
// speech pickers read the same file (apps/desktop/model-roles.js). Read synchronously and cached by
// the file's change time and size: the pickers ask on every call.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { isTaskId, type TaskId } from "./tasks";
import { MAX_SERVERS, normaliseServerUrl, redactUrl, serverName, type ModelServer } from "./servers";

/** "local": this PC (the Ollama Filow talks to anyway, OLLAMA_URL); otherwise a server id. */
export type Pin = { source: string; model: string; agreed?: true };
export type RolesFile = { version: 1; pins: Partial<Record<TaskId, Pin>>; servers: ModelServer[] };

export const EMPTY: RolesFile = { version: 1, pins: {}, servers: [] };

export function rolesPath(): string {
  if (process.env.FILOW_MODEL_ROLES) return process.env.FILOW_MODEL_ROLES;
  const script = process.env.FILOW_SCRIPT || path.join(process.cwd(), "script.md");
  return path.join(path.dirname(script), "model-roles.json");
}

/**
 * The OS key store, the one the desktop app keeps its API keys in (apps/desktop/secrets.js: Electron
 * safeStorage, DPAPI on Windows). The web child requests each operation from the main process.
 * A browser-only run has no key store.
 */
export type SecretBox = { available(): Promise<boolean>; encrypt(text: string): Promise<string>; decrypt(base64: string): Promise<string> };
export const secretBox = async (): Promise<SecretBox | null> => {
  const box = (globalThis as { __filowSecretBox?: SecretBox }).__filowSecretBox;
  try {
    return box && await box.available() ? box : null;
  } catch {
    return null;
  }
};

/** A user and password typed into an address: what the key store keeps, never the file. */
export function credentialsOf(url: unknown): string | null {
  try {
    const u = new URL(String(url));
    return u.username || u.password ? `${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}` : null;
  } catch {
    return null;
  }
}

/**
 * Anything that is not a valid entry is dropped: an old or hand-edited file never breaks a feature.
 * Only encrypted secrets survive cleaning. readRoles migrates older addresses before this step.
 */
export function cleanRoles(raw: unknown): RolesFile {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const servers: ModelServer[] = [];
  for (const s of Array.isArray(r.servers) ? r.servers : []) {
    if (!s || typeof s !== "object") continue;
    const { id, name, url, secret } = s as Record<string, unknown>;
    const ok = normaliseServerUrl(url);
    if (typeof id !== "string" || !/^[a-z0-9-]{1,40}$/i.test(id) || id === "local" || !ok.ok || servers.some((x) => x.id === id)) continue;
    const sealed = typeof secret === "string" && /^[A-Za-z0-9+/=]{1,4096}$/.test(secret) ? secret : undefined;
    servers.push({ id, name: serverName(name, ok.url), url: redactUrl(ok.url), ...(sealed ? { secret: sealed } : {}) });
    if (servers.length >= MAX_SERVERS) break;
  }
  const pins: RolesFile["pins"] = {};
  const rawPins = r.pins && typeof r.pins === "object" ? (r.pins as Record<string, unknown>) : {};
  for (const [task, p] of Object.entries(rawPins)) {
    if (!isTaskId(task) || !p || typeof p !== "object") continue;
    const { source, model, agreed } = p as Record<string, unknown>;
    if (typeof source !== "string" || typeof model !== "string" || !model.trim() || model.length > 200) continue;
    // a pin to a server that is gone is dropped with it
    if (source !== "local" && !servers.some((s) => s.id === source)) continue;
    pins[task] = { source, model: model.trim(), ...(agreed === true && source !== "local" ? { agreed: true as const } : {}) };
  }
  return { version: 1, pins, servers };
}

export class KeyStoreError extends Error {
  constructor(message = "Key store unavailable") {
    super(message);
    this.name = "KeyStoreError";
  }
}

let cache: { file: string; stamp: string; value: RolesFile } | null = null;

export async function readRoles(file = rolesPath(), opts: { strictMigration?: boolean } = {}): Promise<RolesFile> {
  let stamp: string;
  try {
    const st = fs.statSync(file);
    stamp = `${st.mtimeMs}:${st.size}`; // two writes can get the same change time
  } catch {
    return EMPTY;
  }
  if (cache && cache.file === file && cache.stamp === stamp) return cache.value;
  let value = EMPTY;
  let migrationFailed = false;
  try {
    const contents = fs.readFileSync(file, "utf8");
    const raw = JSON.parse(contents) as { servers?: Array<{ url?: unknown; secret?: string }> };
    if (Array.isArray(raw?.servers) && raw.servers.some((s) => credentialsOf(s?.url))) {
      const box = (globalThis as { __filowSecretBox?: SecretBox }).__filowSecretBox;
      if (box) {
        try {
          if (await box.available()) {
            const encrypted = new Map<number, string>();
            for (let i = 0; i < raw.servers.length; i++) {
              const plain = credentialsOf(raw.servers[i]?.url);
              if (plain) encrypted.set(i, await box.encrypt(plain));
            }
            for (const [i, sealed] of encrypted) raw.servers[i].secret = sealed;
            // Another request may have changed the file while the key store was answering.
            if (fs.readFileSync(file, "utf8") !== contents) return readRoles(file, opts);
            return writeRoles(cleanRoles(raw), file);
          }
        } catch {
          // A timeout or failure leaves the stored clear-text entry untouched so a later read can migrate it.
          migrationFailed = true;
        }
      }
    }
    value = cleanRoles(raw);
  } catch {
    /* unreadable: as if nothing was chosen */
  }
  if (migrationFailed) {
    if (cache?.file === file) cache = null;
    if (opts.strictMigration) throw new KeyStoreError();
    return value;
  }
  cache = { file, stamp, value };
  return value;
}

/** The address with its password, decrypted for the one request that needs it; never stored or shown. */
export async function serverAddress(server: ModelServer): Promise<string> {
  if (!server.secret) return server.url;
  const box = await secretBox();
  if (!box) return server.url;
  try {
    const plain = await box.decrypt(server.secret);
    const i = plain.indexOf(":");
    const u = new URL(server.url);
    u.username = encodeURIComponent(i < 0 ? plain : plain.slice(0, i));
    u.password = encodeURIComponent(i < 0 ? "" : plain.slice(i + 1));
    return u.toString().replace(/\/+$/, "");
  } catch {
    return server.url;
  }
}

/** Writes through a temporary file, so a crash never leaves half a file. */
export function writeRoles(next: RolesFile, file = rolesPath()): RolesFile {
  const value = cleanRoles(next);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  renameRetrying(tmp, file);
  cache = null;
  return value;
}

/**
 * On Windows an antivirus or the search indexer can hold a file just written for a moment, and the rename
 * then fails with EPERM, EACCES or EBUSY (graceful-fs retries the same way). Up to about half a second,
 * then the error goes up and the temporary file is removed.
 */
export function renameRetrying(from: string, to: string, tries = 10, waitMs = 50): void {
  for (let i = 1; ; i++) {
    try { fs.renameSync(from, to); return; } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (i >= tries || !(code === "EPERM" || code === "EACCES" || code === "EBUSY")) {
        try { fs.rmSync(from, { force: true }); } catch { /* best effort */ }
        throw e;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs);
    }
  }
}

export const newServerId = () => randomUUID().slice(0, 8);
