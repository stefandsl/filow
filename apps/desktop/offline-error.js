// The error of a request refused while Offline is on. No imports: the browser bundle reads this file too.
const OFFLINE_CODE = "FILOW_OFFLINE";
const OFFLINE_MESSAGE = "Offline mode is on: everything stays on this PC.";

class OfflineError extends Error {
  constructor(message = OFFLINE_MESSAGE) {
    super(message);
    this.name = "OfflineError";
    this.code = OFFLINE_CODE;
  }
}

function isOfflineError(err) {
  let cur = err;
  for (let i = 0; cur && i < 6; i++) {
    if (typeof cur === "object" && (cur.code === OFFLINE_CODE || cur.name === "OfflineError")) return true;
    cur = cur.cause;
  }
  return false;
}

module.exports = { OfflineError, OFFLINE_CODE, OFFLINE_MESSAGE, isOfflineError };
