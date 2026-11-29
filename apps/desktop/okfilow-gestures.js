// OK Filow keyboard gestures, HeyClicky-style (docs/OKFILOW-GAUNTLET.md rows 1-4):
//   talk       hold the talk chord (default Ctrl+Alt)            -> talk:start / talk:end / talk:cancel
//   dictate    hold the dictation chord (default Ctrl+Win)       -> dictate:start / dictate:end / dictate:cancel
//   hands-free dictation (issue #2, like Wispr Flow): press the dictation chord twice, briefly, or in
//              toggle mode press it once and let go               -> dictate:handsfree
//              "Briefly" is what real fingers do on two keys (issue #7: 0.4 to 0.8 s each, not the 0.25 s
//              a single key gets): a press under SHORT_MS counts, also when it was long enough to start
//              a dictation; the second press must begin within DOUBLE_GAP_MS of the first one's end.
//              then press it once more -> dictate:end; Escape -> dictate:cancel
//   hands-free questions: tap the talk chord twice               -> handsfree:toggle
//   text box   tap Ctrl twice, alone                             -> text:open
// A chord must be held ARM_MS before it starts, so quick shortcuts never open the mic. Any other key
// while a chord is down cancels it (Ctrl+Alt is AltGr on many layouts) and nothing fires again until
// every modifier is released. Pure logic: the uiohook wiring lives in okfilow.js.

const ARM_MS = 250;
const TAP_MS = 300; // a press shorter than this is a tap
const DOUBLE_MS = 450; // two taps closer than this are a double tap
const SHORT_MS = 800; // a press of the dictation chord shorter than this is "brief"
const DOUBLE_GAP_MS = 600; // the second brief press starts at most this long after the first one ended

const MODS = ["ctrl", "alt", "shift", "meta"];

/** True when exactly the chord's modifiers are down (no more, no fewer). */
function chordHeld(chord, down) {
  const want = new Set(String(chord).split("+"));
  return MODS.every((m) => Boolean(down[m]) === want.has(m));
}

/**
 * @param {{ talk: () => string, dictate: () => string | null, emit: (ev: string) => void,
 *           dictateMode?: () => "hold" | "toggle",
 *           setTimeout?: typeof setTimeout, clearTimeout?: typeof clearTimeout, now?: () => number }} o
 */
function createGestures(o) {
  const st = o.setTimeout || setTimeout;
  const ct = o.clearTimeout || clearTimeout;
  const now = o.now || Date.now;
  const down = { ctrl: false, alt: false, shift: false, meta: false };
  let active = null; // "talk" | "dictate" while a chord session runs
  let activeSince = 0; // when the keys of the running session went down
  let activeSecond = false; // the running dictation began right after a brief press
  let arming = null; // { kind, timer, since }
  let suppressed = false;
  let leftCtrlAt = null, rightAltAt = null;
  function clearPreview() { o.preview?.(null); }
  let ctrlTap = { since: 0, clean: false, last: 0 };
  // When the last short tap of each chord ended: two close together are a double tap.
  const lastTap = { dictate: 0, talk: 0 };
  // Toggle mode (ported from Handy's transcription_coordinator.rs: a press starts, the next press stops):
  // the chord counts when it is let go cleanly, with no other key in between, so Ctrl+Win+D stays a
  // Windows shortcut. `toggled` is true while such a dictation runs; the talk chord is ignored meanwhile.
  // A double tap in hold mode starts the same kind of session, so one more press (or Escape) ends it.
  let toggled = false;
  let tapping = false; // the dictation chord is down cleanly in toggle mode
  let tapDirty = false; // another key joined the chord: no toggle until every modifier is up
  const toggleMode = () => (o.dictateMode ? o.dictateMode() : "hold") === "toggle";

  const which = () => {
    const d = o.dictate();
    if (toggled || (d && toggleMode())) return d && chordHeld(d, down) ? "dictate-toggle" : toggled ? null : chordHeld(o.talk(), down) ? "talk" : null;
    if (chordHeld(o.talk(), down)) return "talk";
    if (d && chordHeld(d, down)) return "dictate";
    return null;
  };

  function disarm() {
    if (arming) { ct(arming.timer); clearPreview(); }
    arming = null;
  }

  function update(cause) {
    const want = suppressed ? null : which();
    if (want === "dictate-toggle") { if (!tapDirty) tapping = true; }
    else if (tapping) {
      tapping = false;
      // Let go cleanly (not another modifier added): that was a press of the dictation chord.
      if (cause === "up") { toggled = !toggled; o.emit(toggled ? "dictate:handsfree" : "dictate:end"); }
      else tapDirty = true;
    }
    if (active && want !== active) {
      const kind = active;
      active = null;
      if (cause !== "up") tapDirty = true; // another modifier joined: not a press of the chord until every key is up
      // A brief press that was long enough to start a dictation (keys let go cleanly, not another key added).
      const brief = kind === "dictate" && cause === "up" && !tapDirty && now() - activeSince < SHORT_MS;
      if (brief && activeSecond) {
        // The second brief press: the dictation that just started goes on with the keys up.
        toggled = true;
        lastTap.dictate = 0;
        o.emit("dictate:handsfree");
      } else if (kind === "talk" && cause !== "up") {
        // Another modifier joined the talk keys (Ctrl+Alt, then Shift for Ctrl+Alt+Shift+G): that is a
        // shortcut, not a question. Nothing is sent to be answered.
        o.emit("talk:cancel");
      } else {
        o.emit(`${kind}:end`);
        if (brief) lastTap.dictate = now();
      }
    }
    if (arming && want !== arming.kind) {
      if (cause === "down" && !want) suppressed = true;
      const a = arming;
      disarm();
      // A short tap (keys let go, not another modifier added). Two taps of the dictation chord start
      // hands-free dictation; two of the talk chord switch OK Filow's hands-free questions on or off.
      if (cause !== "up") tapDirty = true; // Ctrl+Win+Shift: no tap until every modifier is up
      else if (!tapDirty && now() - a.since < TAP_MS) {
        if (a.kind === "dictate" ? a.second : now() - lastTap[a.kind] < DOUBLE_MS) {
          lastTap[a.kind] = 0;
          if (a.kind === "dictate") { toggled = true; o.emit("dictate:handsfree"); }
          else o.emit("handsfree:toggle");
        } else lastTap[a.kind] = now();
      }
    }
    if (!suppressed && want && want !== "dictate-toggle" && !active && !arming) {
      const kind = want;
      const since = now();
      // Dictation: does this press begin right after a brief one? (Then it is the second of a pair.)
      const second = kind === "dictate" && lastTap.dictate > 0 && since - lastTap.dictate < DOUBLE_GAP_MS;
      arming = { kind, since, second, timer: st(() => { arming = null; active = kind; activeSince = since; activeSecond = second; o.emit(`${kind}:start`); }, ARM_MS) };
      o.preview?.(kind);
    }
  }

  function keydown(mod, isRightAlt = false, at = now(), isLeftCtrl = true) {
    if (!mod) {
      // Another key: whatever chord is down was a shortcut, not a question.
      ctrlTap.clean = false;
      if (tapping || MODS.some((m) => down[m])) tapDirty = true;
      tapping = false;
      disarm();
      if (active) { o.emit(`${active}:cancel`); active = null; }
      if (MODS.some((m) => down[m])) suppressed = true;
      return;
    }
    if (down[mod]) return; // key repeat
    down[mod] = true;
    if (isRightAlt) rightAltAt = at;
    if (mod === "ctrl" && isLeftCtrl) leftCtrlAt = at;
    // Windows synthesizes left Ctrl for AltGr. Native event times survive a busy main thread.
    if (leftCtrlAt !== null && rightAltAt !== null && Math.abs(rightAltAt - leftCtrlAt) <= 3) suppressed = true;
    if (mod === "ctrl" && MODS.every((m) => m === "ctrl" || !down[m])) ctrlTap = { ...ctrlTap, since: now(), clean: true };
    else ctrlTap.clean = false;
    update("down");
  }

  function keyup(mod) {
    if (!mod || !down[mod]) return;
    down[mod] = false;
    if (mod === "alt") rightAltAt = null;
    if (mod === "ctrl") leftCtrlAt = null;
    if (mod === "ctrl" && ctrlTap.clean && now() - ctrlTap.since < TAP_MS) {
      if (now() - ctrlTap.last < DOUBLE_MS) { ctrlTap.last = 0; o.emit("text:open"); }
      else ctrlTap.last = now();
    }
    ctrlTap.clean = false;
    if (!MODS.some((m) => down[m])) { suppressed = false; tapDirty = false; }
    update("up");
  }

  /** Escape stops a hands-free dictation; what was said since the last typed phrase is not typed. */
  function escape() {
    if (!toggled) return;
    toggled = false;
    o.emit("dictate:cancel");
  }

  /** The dictation ended some other way (an error, the setting turned off): the next press starts again. */
  function endToggle() { toggled = false; tapping = false; tapDirty = false; }

  /**
   * Forget every held key. Key-ups that happen on the secure desktop (Win+L, Ctrl+Alt+Del, UAC) never
   * reach the hook, so the caller resets on lock, unlock, suspend and resume.
   */
  function reset() {
    leftCtrlAt = rightAltAt = null;
    clearPreview();
    for (const m of MODS) down[m] = false;
    suppressed = false;
    ctrlTap = { since: 0, clean: false, last: 0 };
    lastTap.dictate = 0;
    lastTap.talk = 0;
    disarm();
    tapping = false;
    tapDirty = false;
    if (active) { o.emit(`${active}:cancel`); active = null; }
    if (toggled) { toggled = false; o.emit("dictate:cancel"); }
  }

  /** Do not arm from modifiers used to click. */
  function mousedown() {
    ctrlTap.clean = false;
    ctrlTap.last = 0;
    // A drag after a confirmed hold belongs to the highlighter.
    if (!active && MODS.some(m => down[m])) keydown(null);
  }

  return {
    keydown, keyup, mousedown, reset, escape, endToggle,
    get active() { return active || (toggled ? "dictate" : null); },
    get anyDown() { return MODS.some((m) => down[m]); },
  };
}

/** Map native hook events before gesture recognition. Some hooks preserve the injected Ctrl scan code. */
function hookKeys(gestures, K, platform) {
  const windows = platform === "win32";
  const mods = new Map([
    [K.Ctrl, "ctrl"], [K.CtrlRight, "ctrl"], [K.Alt, "alt"], [K.AltRight, "alt"],
    [K.Shift, "shift"], [K.ShiftRight, "shift"], [K.Meta, "meta"], [K.MetaRight, "meta"],
  ]);
  if (windows) mods.set(0x21d, "ctrl");
  return {
    down({ keycode, time }) {
      const mod = mods.get(keycode) || null;
      if (keycode) gestures.keydown(mod, windows && keycode === K.AltRight, time, keycode === K.Ctrl || keycode === 0x21d);
      return mod;
    },
    up({ keycode }) { if (keycode) gestures.keyup(mods.get(keycode) || null); },
  };
}

const SHAKE = { legDip: 40, reversals: 3, windowMs: 700 };

/** Native hook coordinates are physical pixels. Only unpressed horizontal moves count. */
function shakeStep(history, event, scale) {
  const samples = history.filter(p => event.at - p.at <= SHAKE.windowMs);
  samples.push(event);
  const leg = SHAKE.legDip * scale;
  let pivot = samples[0], direction = 0, legs = 0;
  for (const point of samples) {
    const dx = point.x - pivot.x;
    if (direction && dx * direction > 0) {
      pivot = point;
    } else if (Math.abs(dx) >= leg && Math.abs(dx) >= Math.abs(point.y - pivot.y)) {
      direction = Math.sign(dx);
      pivot = point;
      if (++legs > SHAKE.reversals) return { samples: [], close: true };
    }
  }
  return { samples, close: false };
}

function createShakeInput({ enabled, scale, close, now = () => performance.now() }) {
  let samples = [];
  const buttons = new Set();
  return {
    reset() { buttons.clear(); samples = []; },
    down(e) { buttons.add(e.button); samples = []; },
    up(e) { buttons.delete(e.button); },
    wheel() { samples = []; },
    move(e) {
      if (!enabled() || buttons.size) { samples = []; return; }
      const result = shakeStep(samples, { x: e.x, y: e.y, at: now() }, scale());
      samples = result.samples;
      if (result.close) close();
    },
  };
}

module.exports = { hookKeys, createShakeInput, shakeStep, createGestures, chordHeld, ARM_MS, TAP_MS, DOUBLE_MS, SHORT_MS, DOUBLE_GAP_MS };
