// Single-point offline guard for the web server process (Electron child or standalone Next.js).
// While FILOW_OFFLINE=1, only the Ollama at OLLAMA_URL (on this PC or where the user
// set it up, never /api/pull) and Filow's own local
// server ports may be reached; redirects to disallowed targets are refused, and turning Offline on
// aborts in-flight and streaming cloud requests before the acknowledgement is sent.
const defaultHttp = require("node:http");
const defaultHttps = require("node:https");
const defaultNet = require("node:net");
const { describeConnect } = require("./connect-target");
const { OfflineError, OFFLINE_CODE, OFFLINE_MESSAGE, isOfflineError } = require("./offline-error");

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 20;

function normHost(h) {
  return String(h || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
}

function isLoopbackHost(h) {
  const n = normHost(h);
  return LOOPBACK.has(n) || /^127(?:\.\d{1,3}){3}$/.test(n) || n.endsWith(".localhost");
}

function isThisPcHost(h, env = process.env) {
  const n = normHost(h);
  if (!n) return false;
  if (isLoopbackHost(n)) return true;
  const lan = normHost(env.FILOW_LAN_IP);
  return Boolean(lan && n === lan);
}

function urlPort(u) {
  if (u.port) return Number(u.port);
  return u.protocol === "https:" || u.protocol === "wss:" ? 443 : 80;
}

function allowedLocalPorts(env = process.env) {
  const ports = new Set();
  for (const name of ["PORT", "SESSION_PORT", "FILOW_HTTPS_PORT"]) {
    const p = Number(env[name]);
    if (Number.isInteger(p) && p > 0 && p <= 65535) ports.add(p);
  }
  return ports;
}

function ollamaOrigin(env = process.env) {
  const raw = (env.OLLAMA_URL || "http://127.0.0.1:11434").trim();
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    const port = urlPort(u);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
    return { protocol: u.protocol, host: normHost(u.hostname), port };
  } catch {
    return null;
  }
}

function isOllamaHost(host, ollama, env) {
  if (host === ollama.host) return true;
  if (isLoopbackHost(ollama.host)) return isLoopbackHost(host);
  return isThisPcHost(ollama.host, env) && isThisPcHost(host, env);
}

function isAllowedOfflineUrl(urlStr, env = process.env) {
  let u;
  try {
    u = new URL(String(urlStr));
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:" && u.protocol !== "ws:" && u.protocol !== "wss:") return false;
  const host = normHost(u.hostname);
  const port = urlPort(u);
  const ollama = ollamaOrigin(env);
  if (ollama && port === ollama.port && u.protocol === ollama.protocol) {
    if (isOllamaHost(host, ollama, env)) return !/\/api\/pull\/?$/i.test(u.pathname);
  }
  return isThisPcHost(host, env) && allowedLocalPorts(env).has(port);
}

function isAllowedOfflineSocket(where, env = process.env) {
  if (!where) return false;
  if (where.path) return true;
  const host = normHost(where.host);
  const port = Number(where.port);
  if (!Number.isInteger(port) || port <= 0) return false;
  const ollama = ollamaOrigin(env);
  if (ollama && port === ollama.port && isOllamaHost(host, ollama, env)) return true;
  return isThisPcHost(host, env) && allowedLocalPorts(env).has(port);
}

function httpArgsUrl(defaultProtocol, args) {
  const first = args[0];
  const second = args[1];
  if (typeof first === "string") return first;
  if (first instanceof URL) return first.href;
  const opts = first && typeof first === "object" ? first : second && typeof second === "object" ? second : {};
  const protocol = opts.protocol || defaultProtocol;
  const host = opts.hostname || opts.host || "localhost";
  const hasPortInHost = typeof host === "string" && /:\d+$/.test(host) && !host.endsWith("]");
  const port = !hasPortInHost && opts.port ? `:${opts.port}` : "";
  const formattedHost = typeof host === "string" && host.includes(":") && !host.startsWith("[") && !hasPortInHost ? `[${host}]` : host;
  const pathname = opts.path || "/";
  return `${protocol}//${formattedHost}${port}${pathname}`;
}

function requestUrlOf(input) {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input && typeof input === "object" && typeof input.url === "string" ? input.url : "";
}

function installOfflineGuard({
  env = process.env,
  target = globalThis,
  http = defaultHttp,
  https = defaultHttps,
  net = defaultNet,
} = {}) {
  if (target.__filowOfflineGuard) return target.__filowOfflineGuard;

  const isOffline = () => env.FILOW_OFFLINE === "1";
  const inFlightFetches = new Set();
  const inFlightHttp = new Set();
  const inFlightSockets = new Set();
  const responseCleanup = typeof FinalizationRegistry === "function"
    ? new FinalizationRegistry(entry => inFlightFetches.delete(entry))
    : null;

  const origFetch = target.fetch;
  const origHttpRequest = http.request;
  const origHttpGet = http.get;
  const origHttpsRequest = https.request;
  const origHttpsGet = https.get;
  const origSocketConnect = net.Socket.prototype.connect;

  if (typeof origFetch === "function") {
    target.fetch = async function guardedFetch(input, init) {
      const initialUrl = requestUrlOf(input);
      if (isOffline() && !isAllowedOfflineUrl(initialUrl, env)) throw new OfflineError();

      const redirectMode = init?.redirect ?? (input instanceof Request ? input.redirect : "follow");
      const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
      const guardController = new AbortController();
      const entry = {
        url: initialUrl,
        offlineAborted: false,
        abort() {
          this.offlineAborted = true;
          guardController.abort(new OfflineError());
        },
      };
      inFlightFetches.add(entry);
      const release = () => inFlightFetches.delete(entry);
      guardController.signal.addEventListener("abort", release, { once: true });
      callerSignal?.addEventListener("abort", release, { once: true });

      const combinedSignal = callerSignal
        ? AbortSignal.any([callerSignal, guardController.signal])
        : guardController.signal;

      try {
        let res;
        if (redirectMode !== "follow") {
          const nextInit = { ...(init || {}), signal: combinedSignal };
          res = await origFetch.call(this, input, nextInit);
        } else {
          let currentUrl = initialUrl;
          let method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
          const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
          let body = init && "body" in init ? init.body : undefined;
          let useOriginalRequest = input instanceof Request;

          for (let hop = 0; ; hop++) {
            if (isOffline() && !isAllowedOfflineUrl(currentUrl, env)) throw new OfflineError();
            if (useOriginalRequest) {
              const req = new Request(input, { ...(init || {}), redirect: "manual", signal: combinedSignal });
              res = await origFetch.call(this, req);
              useOriginalRequest = false;
            } else {
              const hopInit = {
                ...(hop === 0 ? init : {}),
                method,
                headers,
                redirect: "manual",
                signal: combinedSignal,
              };
              if (body !== undefined && method !== "GET" && method !== "HEAD") hopInit.body = body;
              else delete hopInit.body;
              res = await origFetch.call(this, currentUrl, hopInit);
            }
            const location = REDIRECT_STATUS.has(res.status) ? res.headers.get("location") : null;
            if (!location) break;
            await res.body?.cancel().catch(() => {});
            if (hop >= MAX_REDIRECTS) throw new TypeError("fetch failed: too many redirects");
            const nextUrl = new URL(location, currentUrl).href;
            entry.url = nextUrl;
            if (isOffline() && !isAllowedOfflineUrl(nextUrl, env)) throw new OfflineError();
            if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) {
              method = "GET";
              body = undefined;
              headers.delete("content-type");
              headers.delete("content-length");
            }
            if (new URL(nextUrl).origin !== new URL(currentUrl).origin) {
              headers.delete("authorization");
              headers.delete("cookie");
            }
            currentUrl = nextUrl;
          }
        }

        if (entry.offlineAborted) {
          await res.body?.cancel().catch(() => {});
          throw new OfflineError();
        }
        if (!res.body) release();
        else responseCleanup?.register(res, entry);
        return res;
      } catch (err) {
        release();
        if (entry.offlineAborted && !isOfflineError(err)) throw new OfflineError();
        throw err;
      }
    };
  }

  function wrapHttpRequest(orig, defaultProtocol) {
    return function guardedRequest(...args) {
      const url = httpArgsUrl(defaultProtocol, args);
      if (isOffline() && !isAllowedOfflineUrl(url, env)) throw new OfflineError();
      const req = orig.apply(this, args);
      const entry = { url, req };
      inFlightHttp.add(entry);
      req.once("close", () => inFlightHttp.delete(entry));
      return req;
    };
  }

  function wrapHttpGet(reqFn) {
    return function guardedGet(...args) {
      const req = reqFn.apply(this, args);
      req.end();
      return req;
    };
  }

  http.request = wrapHttpRequest(origHttpRequest, "http:");
  http.get = wrapHttpGet(http.request);
  https.request = wrapHttpRequest(origHttpsRequest, "https:");
  https.get = wrapHttpGet(https.request);

  net.Socket.prototype.connect = function guardedConnect(...args) {
    const where = describeConnect(args);
    if (isOffline() && !isAllowedOfflineSocket(where, env)) {
      throw new OfflineError();
    }
    const entry = { where, socket: this };
    inFlightSockets.add(entry);
    this.once("close", () => inFlightSockets.delete(entry));
    return origSocketConnect.apply(this, args);
  };

  function enforceOffline() {
    for (const entry of [...inFlightFetches]) {
      if (!isAllowedOfflineUrl(entry.url, env)) entry.abort();
    }
    for (const entry of [...inFlightHttp]) {
      if (!isAllowedOfflineUrl(entry.url, env)) {
        try { entry.req.destroy(new OfflineError()); } catch { /* already closed */ }
      }
    }
    for (const entry of [...inFlightSockets]) {
      if (!isAllowedOfflineSocket(entry.where, env)) {
        try { entry.socket.destroy(new OfflineError()); } catch { /* already closed */ }
      }
    }
  }

  function uninstall() {
    if (typeof origFetch === "function") target.fetch = origFetch;
    http.request = origHttpRequest;
    http.get = origHttpGet;
    https.request = origHttpsRequest;
    https.get = origHttpsGet;
    net.Socket.prototype.connect = origSocketConnect;
    inFlightFetches.clear();
    inFlightHttp.clear();
    inFlightSockets.clear();
    delete target.__filowOfflineGuard;
  }

  const guard = { enforceOffline, uninstall };
  target.__filowOfflineGuard = guard;
  return guard;
}

function uninstallOfflineGuard(target = globalThis) {
  target.__filowOfflineGuard?.uninstall();
}

module.exports = {
  OfflineError,
  OFFLINE_CODE,
  OFFLINE_MESSAGE,
  isOfflineError,
  isAllowedOfflineUrl,
  isAllowedOfflineSocket,
  installOfflineGuard,
  uninstallOfflineGuard,
};
