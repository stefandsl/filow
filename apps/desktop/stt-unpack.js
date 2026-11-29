// This worker only receives catalogue metadata and a SHA-256-verified archive.
const fs = require("node:fs");
const { pipeline } = require("node:stream/promises");
const { parentPort, workerData } = require("node:worker_threads");
const unbzip2 = require("unbzip2-stream");
const tar = require("tar");

const { archive, into, spec } = workerData;
const prefix = spec.archive + "/";
const unpack = tar.x({
  cwd: into,
  strip: 1,
  strict: true,
  filter(name, entry) {
    if (!name.startsWith(prefix) || !["File", "Directory"].includes(entry.type)) return false;
    return !spec.prune || spec.files.includes(name.slice(prefix.length));
  },
});
pipeline(fs.createReadStream(archive), unbzip2(), unpack).catch(err => {
  parentPort.postMessage(String(err.message || err));
  process.exitCode = 1;
});
