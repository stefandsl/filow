// Other assistants on this PC (Claude Code, Codex, Cursor) may work with Filow over MCP, the protocol they
// already speak: one address on 127.0.0.1, off until the user switches it on in Settings, with a key.
//
// What they can do: see whether Filow is presenting, read the talking points (its own switch) and put a
// question to OK Filow (its own switch), which waits like a paired phone's: the user says yes to each one.
// What they cannot do: see the screen, hear the microphone, control an app, or answer one of Filow's questions.
//
// - Nothing is read before the key is right. settings.json keeps only a hash of the key; it is shown once.
// - A web page never gets in: a request with an Origin, or with another Host than ours, is refused.
// - An assistant may pass what it reads on to its own maker, so Offline refuses everything but the status.
//
// Protocol: revision 2026-07-28 (every request stands alone) and the revisions before it (an "initialize" first).
const http = require("node:http");
const crypto = require("node:crypto");
const { cleanDeviceName, PHONE_INBOX_TTL_MS, PHONE_QUESTION_MAX } = require("./okfilow-phone");

const MODERN = "2026-07-28";
// Not 2025-03-26: it asks for batches, which this server refuses.
const LEGACY = ["2025-11-25", "2025-06-18"];
const META = "io.modelcontextprotocol/";
const BODY_MAX = 64 * 1024;
const CALLS_PER_MINUTE = 120;
const WAIT_MAX_S = 25;
const KEPT_QUESTIONS = 20;
const KEPT_NAMES = 32;
const POINTS_MAX = 200_000;
const ANSWER_MAX = 20_000;

const hashOf = (key) => crypto.createHash("sha256").update(key).digest("hex");
const keyMatches = (header, hash) => {
  const key = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(typeof header === "string" ? header : "")?.[1];
  return Boolean(key && /^[0-9a-f]{64}$/.test(hash || "")) && crypto.timingSafeEqual(Buffer.from(hashOf(key), "hex"), Buffer.from(hash, "hex"));
};

const ID = { type: "object", properties: { id: { type: "string", description: "The id filow_ask returned." } }, required: ["id"], additionalProperties: false };
const TOOLS = [
  { name: "filow_status", title: "Filow status", description: "Whether Filow is offline, presenting now, and what the user lets you do.", inputSchema: { type: "object", additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: "filow_talking_points", title: "Read the talking points", description: "The talking points open in Filow, as Markdown. Only when the user allowed it in Filow's Settings.", inputSchema: { type: "object", additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: "filow_ask", title: "Ask OK Filow", description: `Puts one question (at most ${PHONE_QUESTION_MAX} characters) to OK Filow. The user sees it and must say yes before it is answered, so it can take minutes. Returns an id for filow_answer.`, inputSchema: { type: "object", properties: { question: { type: "string", maxLength: PHONE_QUESTION_MAX } }, required: ["question"], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true } },
  { name: "filow_answer", title: "Read OK Filow's answer", description: "The state of a question, and its answer once there is one.", inputSchema: { ...ID, properties: { ...ID.properties, wait_seconds: { type: "integer", minimum: 0, maximum: WAIT_MAX_S, description: "Wait this long for a change before answering." } } }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: "filow_cancel", title: "Cancel a question", description: "Takes back a question you asked, or stops its answer.", inputSchema: ID, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
];
const INSTRUCTIONS = "Filow is the user's speaking companion. Questions need the user's yes inside Filow: ask one at a time, then wait with filow_answer. Never tell the user what to answer to Filow's own notices.";
/** Questions still on their way: these can change, and be taken back. */
const OPEN = new Set(["waiting", "answering"]);

class RpcError extends Error {
  constructor(status, code, message, data) { super(message); Object.assign(this, { status, code, data }); }
}

/**
 * deps: getSettings() / saveSettings(next) (settings.json); port; version; logLine;
 * facts() -> { offline, presenting, okFilow } (read at every call);
 * readPoints() -> the talking points;
 * ask({ text, device }) -> { answer, key } and withdraw(key) (OK Filow's inbox, okfilow.js);
 * mayAsk(on): the right to ask changed (its waiting questions leave the inbox);
 * signal(kind, name): something went to an assistant (the "Going outside" signal).
 */
function createAssistants({ getSettings, saveSettings, port, version, logLine = () => {}, facts, readPoints, ask, withdraw = () => {}, mayAsk = () => {}, signal = () => {}, now = Date.now }) {
  let server = null, state = "off", last = null, calls = [];
  /** Old revisions name the assistant once, at "initialize": session id -> name. New ones name it in every request. */
  const names = new Map();
  /** Questions asked since the start: our own id -> { key, state, text, at }. */
  const questions = new Map();
  const waiters = new Set();
  const saved = () => { const s = getSettings().assistants; return s && typeof s === "object" ? s : {}; };
  const changed = () => { for (const w of [...waiters]) w(); };

  /** What the settings page may know: never the key, only whether there is one. */
  const status = () => {
    const s = saved();
    return { on: s.on === true, points: s.points === true, ask: s.ask === true, hasKey: Boolean(s.keyHash), state, windows: process.platform === "win32", url: `http://127.0.0.1:${port}/mcp`, last };
  };

  // ---- questions -------------------------------------------------------------------------------------------
  const stateOf = (q) => (q.state === "waiting" && now() - q.at >= PHONE_INBOX_TTL_MS ? "expired" : q.state);
  /** The inbox or the panel says what became of a question: "opened", "answering", "answered" (with the text), "declined", "dropped", "failed" or "cancelled". */
  function update(key, next, text = "") {
    for (const q of questions.values()) {
      if (q.key !== key || !OPEN.has(q.state)) continue;
      // On screen now: it can no longer expire in the inbox, and the panel closes it after a minute.
      if (next === "opened") { q.at = now(); continue; }
      q.state = next;
      q.text = next === "answered" ? String(text).slice(0, ANSWER_MAX) : "";
      changed();
    }
  }
  function takeBackAll() {
    for (const q of questions.values()) if (OPEN.has(q.state)) { q.state = "cancelled"; withdraw(q.key); }
    changed();
  }

  // ---- tools -----------------------------------------------------------------------------------------------
  const refuse = (text) => ({ content: [{ type: "text", text }], isError: true });
  const reply = (data) => ({ content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data });
  const OFFLINE = "Filow is Offline. Nothing is given to an assistant until the user switches Offline off.";
  const question = (args) => questions.get(typeof args.id === "string" ? args.id : "");

  const run = {
    filow_status() {
      const f = facts(), s = saved();
      return reply({ offline: f.offline, presenting: f.offline ? null : f.presenting, may_read_talking_points: s.points === true && !f.offline, may_ask: s.ask === true && f.okFilow && !f.offline });
    },
    async filow_talking_points(_args, who) {
      if (facts().offline) return refuse(OFFLINE);
      if (saved().points !== true) return refuse("The user has not allowed this. They can in Filow: Settings, Assistants on this PC, \"May read my talking points\".");
      const text = String(await readPoints());
      if (saved().points !== true || facts().offline) return refuse("The user has just switched this off.");
      signal("script", who);
      return { content: [{ type: "text", text: text.slice(0, POINTS_MAX) }] };
    },
    filow_ask(args, who) {
      if (facts().offline) return refuse(OFFLINE);
      if (saved().ask !== true) return refuse("The user has not allowed this. They can in Filow: Settings, Assistants on this PC, \"May ask OK Filow\".");
      const r = ask({ text: args.question, device: who });
      if (r.answer === "bad") return refuse(`The question must be plain text of 1 to ${PHONE_QUESTION_MAX} characters.`);
      if (r.answer === "busy") return refuse("A question of yours is already waiting, or the user ignored the last one a moment ago. Wait, then try again.");
      if (r.answer !== "asked") return refuse("OK Filow is switched off, so nobody can answer.");
      const id = crypto.randomBytes(9).toString("base64url");
      questions.set(id, { key: r.key, state: "waiting", text: "", at: now() });
      for (const [old, o] of questions) if (questions.size > KEPT_QUESTIONS && !OPEN.has(stateOf(o))) questions.delete(old);
      return reply({ id, state: "waiting", note: "The user must open this question in Filow and say yes." });
    },
    async filow_answer(args, _who, gone) {
      const q = question(args);
      if (!q) return refuse("There is no question with this id.");
      const seconds = Math.min(WAIT_MAX_S, Math.max(0, Number(args.wait_seconds) || 0));
      const was = stateOf(q);
      if (seconds && OPEN.has(was)) {
        await new Promise((resolve) => {
          const done = () => { clearTimeout(timer); waiters.delete(look); resolve(); };
          const look = () => { if (stateOf(q) !== was) done(); };
          const timer = setTimeout(done, seconds * 1000);
          waiters.add(look);
          gone(done);
        });
      }
      if (facts().offline) return refuse(OFFLINE);
      if (saved().ask !== true) return refuse("The user switched questions off.");
      const s = stateOf(q);
      if (s === "answered") signal("ask", _who);
      return reply(s === "answered" ? { state: s, answer: q.text } : { state: s });
    },
    filow_cancel(args) {
      const q = question(args);
      if (!q) return refuse("There is no question with this id.");
      if (OPEN.has(q.state)) { q.state = "cancelled"; withdraw(q.key); changed(); }
      return reply({ state: stateOf(q) });
    },
  };

  // ---- protocol --------------------------------------------------------------------------------------------
  const nameOf = (info) => cleanDeviceName(info?.title) || cleanDeviceName(info?.name);
  const decoded = (value) => { const m = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(value ?? ""); return m ? Buffer.from(m[1], "base64").toString("utf8") : value; };

  /** Checks one message against its headers. Returns whether it follows the new revision. */
  function revision(req, msg) {
    const header = req.headers["mcp-protocol-version"], body = msg.params?._meta?.[`${META}protocolVersion`];
    if (body === undefined && header !== MODERN) {
      if (header === undefined || LEGACY.includes(header) || msg.method === "initialize") return false;
      throw new RpcError(400, -32022, "Unsupported protocol version", { supported: [MODERN], requested: String(header) });
    }
    const mismatch = (what) => new RpcError(400, -32020, `Header mismatch: ${what}`);
    if (header === undefined || header !== body) throw mismatch("MCP-Protocol-Version");
    if (header !== MODERN) throw new RpcError(400, -32022, "Unsupported protocol version", { supported: [MODERN], requested: String(header) });
    if (req.headers["mcp-method"] !== msg.method) throw mismatch("Mcp-Method");
    if (msg.method === "tools/call" && decoded(req.headers["mcp-name"]) !== msg.params?.name) throw mismatch("Mcp-Name");
    return true;
  }

  async function answer(req, res, msg) {
    const modern = revision(req, msg);
    const params = msg.params && typeof msg.params === "object" ? msg.params : {};
    const who = (modern ? nameOf(params._meta?.[`${META}clientInfo`]) : names.get(req.headers["mcp-session-id"])) || "Assistant";
    const serverInfo = { name: "filow", title: "Filow", version };
    const whole = (r, cache) => (modern ? { resultType: "complete", ...r, ...(cache ? { ttlMs: 0, cacheScope: "private" } : {}) } : r);
    switch (msg.method) {
      case "server/discover":
        if (!modern) break;
        return whole({ supportedVersions: [MODERN], capabilities: { tools: {} }, instructions: INSTRUCTIONS, _meta: { [`${META}serverInfo`]: serverInfo } }, true);
      case "initialize": {
        if (modern) break;
        const id = crypto.randomUUID();
        names.set(id, nameOf(params.clientInfo));
        for (const old of names.keys()) { if (names.size <= KEPT_NAMES) break; names.delete(old); }
        res.setHeader("Mcp-Session-Id", id);
        return { protocolVersion: LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0], capabilities: { tools: {} }, serverInfo, instructions: INSTRUCTIONS };
      }
      case "ping":
        return whole({});
      case "tools/list":
        return whole({ tools: TOOLS }, true);
      case "tools/call": {
        if (!Object.hasOwn(run, params.name)) throw new RpcError(400, -32602, "Unknown tool");
        const args = params.arguments && typeof params.arguments === "object" ? params.arguments : {};
        last = { name: who, tool: params.name, at: now() };
        logLine(`assistant: ${params.name}`);
        return whole(await run[params.name](args, who, (fn) => res.once("close", fn)));
      }
    }
    throw new RpcError(modern ? 404 : 200, -32601, "Method not found");
  }

  const readBody = (req) => new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > BODY_MAX) { reject(new RpcError(413, -32600, "Too large")); req.removeAllListeners("data"); req.resume(); } else parts.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(parts).toString("utf8")));
    req.on("error", reject);
    req.on("close", () => reject(new Error("gone")));
  });

  async function serve(req, res) {
    const send = (code, body, headers = {}) => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(code, { "Cache-Control": "no-store", ...(body ? { "Content-Type": "application/json" } : {}), ...headers });
      res.end(body ? JSON.stringify(body) : undefined);
    };
    // A page in the browser always sends its Origin; a page that points its own name at 127.0.0.1 sends that name as Host.
    if (req.headers.origin !== undefined || ![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) return send(403);
    if (!keyMatches(req.headers.authorization, saved().keyHash)) return send(401, null, { "WWW-Authenticate": "Bearer" });
    if (req.url !== "/mcp") return send(404);
    if (req.method !== "POST") return send(405, null, { Allow: "POST" });
    const t = now();
    calls = calls.filter((c) => t - c < 60_000);
    if (calls.length >= CALLS_PER_MINUTE) return send(429, null, { "Retry-After": "10" });
    calls.push(t);
    let id = null;
    try {
      let msg;
      const text = await readBody(req);
      try { msg = JSON.parse(text); } catch { throw new RpcError(400, -32700, "Not JSON"); }
      if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") throw new RpcError(400, -32600, "Not one JSON-RPC request");
      if (msg.id === undefined) return send(202);
      if (typeof msg.id !== "string" && typeof msg.id !== "number") throw new RpcError(400, -32600, "Bad id");
      id = msg.id;
      const result = await answer(req, res, msg);
      // Switched off, or a new key, while it was answered: this key gets nothing more.
      if (!keyMatches(req.headers.authorization, saved().keyHash)) return send(401);
      send(200, { jsonrpc: "2.0", id, result });
    } catch (err) {
      if (err instanceof RpcError) return send(err.status, { jsonrpc: "2.0", ...(id === null ? {} : { id }), error: { code: err.code, message: err.message, ...(err.data ? { data: err.data } : {}) } });
      if (err.message !== "gone") logLine(`assistant: request failed (${err.code || err.name})`);
      send(500, { jsonrpc: "2.0", ...(id === null ? {} : { id }), error: { code: -32603, message: "Filow could not do this" } });
    }
  }

  // ---- on and off ------------------------------------------------------------------------------------------
  function close() {
    if (!server) return Promise.resolve();
    const old = server;
    server = null;
    names.clear();
    takeBackAll();
    return new Promise((resolve) => { old.close(() => resolve()); old.closeAllConnections(); });
  }
  function open() {
    return new Promise((resolve) => {
      const s = http.createServer({ headersTimeout: 10_000, requestTimeout: 30_000 }, (req, res) => { void serve(req, res); });
      s.maxConnections = 32;
      s.once("error", (err) => {
        if (server === s) server = null;
        state = err.code === "EADDRINUSE" ? "busy" : "failed";
        logLine(`assistant: not listening (${err.code || "error"})`);
        resolve();
      });
      s.listen(port, "127.0.0.1", () => { state = "on"; logLine("assistant: listening on this PC"); resolve(); });
      server = s;
    });
  }
  /** Brings the server in line with what is saved. One change at a time, in order. */
  let turn = Promise.resolve();
  const apply = () => (turn = turn.then(async () => {
    const s = saved(), on = s.on === true && Boolean(s.keyHash);
    mayAsk(on && s.ask === true);
    if (on && !server) await open();
    if (!on) { await close(); state = "off"; }
  }));

  /**
   * One change from the settings page: { on?, points?, ask?, newKey? }. The first "on" makes a key. A new key
   * ends the old one at once. Returns { status, key? }: the key only here, only this once.
   */
  async function configure(patch) {
    const p = patch && typeof patch === "object" ? patch : {}, next = { ...saved() };
    for (const k of ["on", "points", "ask"]) if (typeof p[k] === "boolean") next[k] = p[k];
    let key;
    if (p.newKey === true || (next.on && !next.keyHash)) {
      key = crypto.randomBytes(32).toString("base64url");
      next.keyHash = hashOf(key);
    }
    try {
      saveSettings({ ...getSettings(), assistants: next });
    } catch (err) {
      // The user took something away and it could not be saved: nothing goes out until it can.
      if (p.on === false || p.points === false || p.ask === false || p.newKey === true) {
        mayAsk(false);
        await (turn = turn.then(close));
        state = "off";
      }
      throw err;
    }
    if (key || next.ask !== true) takeBackAll();
    if (key) await (turn = turn.then(close));
    await apply();
    return { status: status(), ...(key ? { key } : {}) };
  }
  /** Ignored three times in a row in the panel: the right to ask goes, like a phone's. */
  const askOff = () => configure({ ask: false }).catch(() => logLine("assistant: settings not saved, so the address is closed"));
  /** Offline was switched on: what waits is taken back. */
  const offlineChanged = () => { if (facts().offline) takeBackAll(); };

  return { waiting: () => waiters.size, status, configure, apply, update, askOff, offlineChanged, stop: () => (turn = turn.then(close)) };
}

module.exports = { createAssistants, TOOLS, MODERN, LEGACY };
