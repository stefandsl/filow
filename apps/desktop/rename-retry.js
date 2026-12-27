// Windows can refuse a rename for a moment while another process (an antivirus scan, the search indexer,
// a reader of the old file) holds the target: EPERM, EACCES or EBUSY. Retry a few times before giving up.
// Same rule as apps/web/lib/modelRoles/store.ts renameRetrying (R688).
const fs = require("node:fs");

const BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);

/** fs.renameSync, retried up to `tries` times `waitMs` apart while Windows says the file is busy; any other error at once. */
function renameRetrying(from, to, tries = 10, waitMs = 50) {
  for (let i = 1; ; i++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (e) {
      if (i >= tries || !BUSY.has(e && e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs);
    }
  }
}

module.exports = { renameRetrying };
