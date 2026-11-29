// The offer and the transfer queue use the same ordered list and byte counts.
const pins = require("./setup-sizes.json");
const totalBytes = items => items.reduce((sum, item) => sum + item.bytes, 0);

async function quoteSetup(names, { catalog, speechBytes, cleanupBytes, installerUrl, platform, request, hasBlob }) {
  const items = [];
  const counted = new Set();
  if (installerUrl && names.some(name => catalog[name]?.ollama)) {
    let bytes = pins.installers[platform];
    if (request) {
      const response = await request(installerUrl, { method: "HEAD" });
      bytes = Number(response.headers.get("content-length"));
      if (!response.ok || !Number.isSafeInteger(bytes) || bytes <= 0) throw Error("Ollama installer size unavailable");
    }
    items.push({ name: "ollama-installer", bytes });
  }
  for (const name of new Set(names)) {
    if (name === "nemotron-streaming") items.push({ name, bytes: speechBytes });
    else if (name === "s1-mini") items.push({ name, bytes: cleanupBytes });
    else if (catalog[name]?.ollama) {
      let blobs = pins.models[name];
      if (request) {
        const [model, tag = "latest"] = name.split(":");
        const res = await request(`https://registry.ollama.ai/v2/library/${model}/manifests/${tag}`);
        if (!res.ok) throw Error("Ollama manifest unavailable");
        const manifest = await res.json();
        blobs = [...manifest.layers, manifest.config];
      }
      let bytes = 0;
      const missing = [];
      for (const { digest, size } of blobs) {
        if (!/^sha256:[a-f0-9]{64}$/.test(digest) || !Number.isSafeInteger(size) || size < 0) throw Error("Invalid Ollama manifest");
        if (!counted.has(digest) && !hasBlob(digest, size)) {
          bytes += size;
          missing.push(digest);
        }
        counted.add(digest);
      }
      items.push({ name, bytes, missing });
    }
  }
  return items;
}

async function runQueue(queue, transfer, checkpoint, report, now = Date.now) {
  const total = totalBytes(queue.items);
  let done = totalBytes(queue.items.slice(0, queue.next));

  for (; queue.next < queue.items.length;) {
    const item = queue.items[queue.next];
    let firstSample;
    const progress = received => {
      const loaded = done + Math.min(item.bytes, Math.max(0, received));
      const time = now();
      if (received > 0 && !firstSample) firstSample = { loaded, time };
      // The first chunk includes connection startup and may include a resumed part.
      const elapsed = firstSample ? time - firstSample.time : 0;
      const rate = elapsed >= 1000 && (elapsed >= 5000 || loaded - firstSample.loaded >= 1e6) ? (loaded - firstSample.loaded) / elapsed : 0;
      report({ name: item.name, loaded, total, percent: Math.min(99, Math.floor(loaded * 100 / (total || 1))),
        seconds: rate > 0 ? Math.ceil((total - loaded) / rate / 1000) : null });
    };
    progress(0);
    await transfer(item, progress);
    done += item.bytes;
    queue.next++;
    checkpoint();
  }
  report(null);
}

async function waitForPull(request, wait = () => new Promise(resolve => setTimeout(resolve, 3000))) {
  for (;;) {
    const response = await request();
    if (response.status !== 409) return response;
    const detail = await response.clone().json().catch(() => null);
    if (detail?.error !== "model_busy") return response;
    await response.body?.cancel();
    await wait();
  }
}

function pullFailure(message) {
  const error = Error(message);
  if (/ENOSPC|no space left|not enough (?:free )?(?:disk )?space|disk (?:is )?full/i.test(message)) error.key = "setup.diskFull";
  return error;
}

async function pullModel(response, progress, missing) {
  if (!response.ok || !response.body) {
    const detail = await response.json().catch(() => null);
    const error = pullFailure(detail?.error || `Model request failed (${response.status})`);
    if (!error.key && response.status === 409) error.key = "setup.pullConflict";
    throw error;
  }
  const decoder = new TextDecoder(), layers = new Map();
  let pending = "", success = false;
  function line(text) {
    if (!text.trim()) return;
    const event = JSON.parse(text);
    if (event.error) throw pullFailure(event.error);
    if (event.status === "success") success = true;
    if (event.digest && (!missing || missing.includes(event.digest)) && Number.isFinite(event.completed)) {
      layers.set(event.digest, event.completed);
      progress([...layers.values()].reduce((a, b) => a + b, 0));
    }
  }
  for await (const chunk of response.body) {
    pending += decoder.decode(chunk, { stream: true });
    const lines = pending.split("\n");
    pending = lines.pop();
    lines.forEach(line);
  }
  line(pending + decoder.decode());
  if (!success) throw Error("Model download interrupted");
}

module.exports = { quoteSetup, totalBytes, runQueue, pullModel, waitForPull };
