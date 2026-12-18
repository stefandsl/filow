/**
 * Where a net.Socket#connect call goes, from its arguments: { host, port } for TCP, { path } for a
 * named pipe or Unix socket. net.connect() hands connect() its already normalized arguments as an
 * array ([options, callback]); a direct call passes (options), (port, host) or (path).
 */
function describeConnect(args) {
  let a = args[0];
  if (Array.isArray(a)) a = a[0];
  if (a && typeof a === "object") {
    if (a.path) return { path: String(a.path) };
    return { host: a.host ? String(a.host) : "localhost", port: Number(a.port) };
  }
  if (typeof a === "number" || (typeof a === "string" && /^\d+$/.test(a))) {
    return { host: typeof args[1] === "string" ? args[1] : "localhost", port: Number(a) };
  }
  if (typeof a === "string") return { path: a };
  return null;
}

module.exports = { describeConnect };
