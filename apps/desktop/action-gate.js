// Filow's grant gate for X-14 Computer Use (bound per N-04: user, target window, action, payload, turn).
// Decides every step BEFORE any input is sent to any app.
const crypto = require("node:crypto");

const GRANT_TTL_MS = 120_000;

const HARD_DENY_CATEGORIES = new Set([
  "own_window",
  "elevated_target",
  "password_field",
  "target_changed",
  "model_blocked",
  "invalid_binding",
]);

const japaneseWords = new Intl.Segmenter("ja", { granularity: "word" });

function foldLabel(text) {
  const folded = text.normalize("NFKC").toLowerCase().normalize("NFD")
    .replace(/([\p{Script=Latin}\p{Script=Cyrillic}])\p{M}+/gu, "$1").normalize("NFC").replace(/[’‘]/g, "'");
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(folded)
    ? Array.from(japaneseWords.segment(folded), token => token.segment).join(" ") : folded;
}

// Terms are split at top-level "|" only. A trailing * marks a stem: up to six more letters
// (an inflected ending, not a compound word).
function commands(...groups) {
  const terms = groups.flatMap(group => group.match(/(?:\([^()]*\)|[^|()])+/g)).map(term =>
    foldLabel(term).replace(/ +/g, "\\s+").replace(/\*$/, "[\\p{L}\\p{M}]{0,6}"));
  return new RegExp("(?<![\\p{L}\\p{M}\\p{N}_])(?:" + terms.join("|") + ")(?![\\p{L}\\p{M}\\p{N}_])", "u");
}

const phrases = (...groups) => new RegExp(commands(...groups).source, "gu");

const RISKY_PATTERNS = [
  {
    category: "payment",
    pattern: /\b(pay\s*now|payment|checkout|purchase|buy\s*now|place\s*order|complete\s*order|credit\s*card|debit\s*card|cvv|billing|wire\s*transfer|send\s*money|donate\s*now|stripe|paypal)\b/i,
  },
  {
    category: "account_creation",
    pattern: /\b(create\s*(an?\s*)?account|sign\s*up|signup|register\s*(now|account)?|new\s*account|join\s*now|create\s*profile)\b/i,
  },
  {
    category: "terms_acceptance",
    pattern: /\b(terms\s*of\s*(service|use)|privacy\s*policy|accept\s*(all\s*)?(terms|cookies|agreement)|i\s*agree|cookie\s*consent|eula|end\s*user\s*license|legal\s*agreement)\b/i,
  },
  {
    category: "sending_message",
    pattern: /\b(send\s*(email|e-mail|message|mail|chat|reply|sms|dm)|compose\s*email|post\s*(comment|reply|message|tweet)|publish\s*post|submit\s*comment)\b/i,
  },
  {
    category: "delete",
    pattern: commands(
      "delete|remove|erase|discard|trash|permanently|cannot be undone|don't save|do not save",
      "empty recycle bin|empty the recycle bin|empty bin|move to (?:the )?recycle bin",
      // Past participles and nouns ("Elementi eliminati", "Cancellazioni recenti") name no action.
      "elimin(?!at|ad|azion)*|cancell(?!eri|ett|at|azion)*|rimuov*|scarta|non salvare|svuot*|sposta nel cestino",
      // Folded, the Romanian imperative "Eliminați" is spelled like the Italian participle; it leads the label.
      "^eliminati|șterg*|renunț*|nu salv*|golește|goliți|golire coș(?:ul)?|mută în coș(?:ul)?(?: de reciclare)?",
      "mutați în coș(?:ul)?(?: de reciclare)?|mutare în coș(?:ul)?(?: de reciclare)?",
      "удал(?!енн)*|стереть|отбросить|не сохранять|очист*|переместить в корзину",
      "lösch*|entfernen|verwerfen|nicht speichern|leeren|leert|entleeren|in den papierkorb verschieben",
      "supprimer|supprimez|effacer|jeter|abandonner|ne pas enregistrer|vider|videz",
      "déplacer vers la corbeille|mettre à la corbeille",
      "borr(?!ador)*|descartar|no guardar|vaciar|vacíe|vacíen|quitar|mover a la papelera", "削除|消去|破棄|保存しない"),
    // Removing text formatting deletes nothing.
    except: phrases(
      "(?:remove|clear|delete|erase) (?:all )?formatting",
      "(?:rimuovi|elimina|cancella|togli) (?:la )?formattazione",
      "formatierung(?:en)? (?:entfernen|löschen)",
      "(?:supprimer|effacer|enlever) (?:la )?mise en forme",
      "(?:quitar|eliminar|borrar) (?:el )?formato",
      "(?:eliminați|elimină|ștergeți|șterge) formatarea",
      "(?:очистить|удалить) (?:форматирование|формат)"),
    explanation: "This step may delete or discard an item.",
  },
  {
    category: "sign_out",
    pattern: commands("sign out|log out|logout|sign-out|log off", "disconnetti|disconnettersi",
      "deconectare|deconectează-te|deconectați-vă", "выйти из аккаунта", "abmelden|ausloggen",
      "déconnexion|déconnecter", "cerrar sesión|desconectarse|desconectar", "ログアウト|サインアウト"),
    explanation: "This step may sign you out.",
  },
  {
    category: "quit_app",
    pattern: commands("quit|exit", "esci|uscire|termina", "ieșire|ieși|ieșiți", "выход|выйти|завершить",
      "beenden", "quitter", "salir", "終了"),
    // Leaving full screen keeps the app open; "Exit code" is a noun.
    except: phrases(
      "exit codes?",
      "(?:exit|quit|leave) (?:the )?(?:full screen|fullscreen)(?: mode)?",
      "(?:esci|uscire) (?:da|dalla)(?: modalità)?(?: a)? schermo intero",
      "(?:vollbild|vollbildmodus) (?:beenden|verlassen)",
      "quitter (?:le )?(?:mode )?plein écran",
      "salir (?:de|del)(?: modo)?(?: de)? pantalla completa",
      "(?:ieșire|ieși|ieșiți) din(?: modul)? ecran(?:ul)? complet",
      "(?:выйти|выход) из полноэкранного режима"),
    explanation: "This step may quit the app.",
  },
  {
    category: "close_window_or_tab",
    pattern: commands("close", "chiudi|chiudere", "închid*", "закр[ыо]*", "schließen|schliessen",
      "fermer", "cerrar", "閉じる"),
    // A close-up is a picture; a sidebar or panel closes inside the window.
    except: phrases("close-ups?", "close (?:the )?(?:sidebar|side panel|panel|pane)"),
    explanation: "This step may close a window or tab.",
  },
];

const PASSWORD_PATTERN = /\b(password|passcode|passphrase|pin\s*code|one-time\s*code|otp|2fa|mfa\s*code|secret\s*key)\b/i;

function payloadDigest(action) {
  const canonical = JSON.stringify({
    name: action?.name || "",
    args: action?.args || {},
  });
  return crypto.createHash("sha256").update(canonical).digest("hex").slice(0, 24);
}

/** Find any UIA element covering the target normalized coordinates (x, y). */
function elementAtCoords(action, elements) {
  if (!Array.isArray(elements) || !action?.args) return null;
  const x = typeof action.args.x === "number" ? action.args.x : null;
  const y = typeof action.args.y === "number" ? action.args.y : null;
  if (x === null || y === null) return null;
  // Prefer smallest enclosing element (most specific control)
  let best = null;
  let bestArea = Infinity;
  for (const el of elements) {
    if (!el || typeof el !== "object") continue;
    if (x >= el.x1 && x <= el.x2 && y >= el.y1 && y <= el.y2) {
      const area = (el.x2 - el.x1) * (el.y2 - el.y1);
      if (area < bestArea) {
        bestArea = area;
        best = el;
      }
    }
  }
  return best;
}

// The labels the gate reads: the element at the point, or the keyboard focus (null). A drag reads both ends.
function targetLocations({ name, args }) {
  if (name === "drag_and_drop") return [
    { x: args.start_x, y: args.start_y }, { x: args.end_x, y: args.end_y },
  ];
  if (["press_key", "key_down", "key_up", "hotkey"].includes(name)) return [null];
  if (Number.isFinite(args?.x) && Number.isFinite(args?.y)) return [{ x: args.x, y: args.y }];
  return name === "type" ? [null] : [];
}

function resolveTargets(locations, elements, focused) {
  return locations.map(point => point ? elementAtCoords({ args: point }, elements) : focused || null);
}

function shortcutCategory(action) {
  const aliases = { control: "ctrl", option: "alt", del: "delete", command: "cmd", meta: "cmd", super: "cmd", win: "cmd" };
  const keys = action.name === "hotkey" ? action.args.keys :
    ["press_key", "key_down"].includes(action.name) ? [action.args.key] : [];
  if (!keys.length) return null;
  const chord = new Set(keys.map(key => {
    const k = key.trim().toLowerCase().replace(/_[lr]$/, "");
    return aliases[k] || k;
  }));
  if (chord.has("delete") || (chord.has("cmd") && (chord.has("backspace") || chord.has("bs")))) return "delete";
  if ((chord.has("ctrl") || chord.has("cmd")) && chord.has("q")) return "quit_app";
  if (((chord.has("alt") || chord.has("ctrl")) && chord.has("f4")) ||
      ((chord.has("ctrl") || chord.has("cmd")) && chord.has("w"))) return "close_window_or_tab";
  return null;
}

/**
 * Evaluates whether a single proposed step may run.
 * Always refuses (hard deny, confirmable: false):
 *   - Filow's own window
 *   - Elevated / administrator targets
 *   - Password fields
 *   - Target window changed since binding
 *   - Model safety_decision === "blocked"
 * Always refuses unless the user explicitly confirmed this exact step (requiresConfirmation: true):
 *   - Payment / checkout
 *   - Account creation
 *   - Terms acceptance
 *   - Sending messages
 *   - Model safety_decision === "require_confirmation"
 */
function evaluateActionGate({ binding, target, action, elements = [], confirmedGrant = null, now = Date.now() }) {
  if (!binding || !binding.userId || !binding.turnId || !binding.targetHwnd || !binding.snapshotId) {
    return { allowed: false, confirmable: false, requiresConfirmation: false, category: "invalid_binding", reason: "Missing N-04 binding fields" };
  }
  if (!target || typeof target !== "object") {
    return { allowed: false, confirmable: false, requiresConfirmation: false, category: "target_changed", reason: "Target window unavailable" };
  }
  if (target.own === true || /^filow(\.exe)?$/i.test(String(target.exe || ""))) {
    return { allowed: false, confirmable: false, requiresConfirmation: false, category: "own_window", reason: "Filow never automates its own window" };
  }
  if (target.elevated === true) {
    return { allowed: false, confirmable: false, requiresConfirmation: false, category: "elevated_target", reason: "Target window is elevated (administrator)" };
  }
  const changedBounds = "bounds" in binding && ["x", "y", "width", "height"].some((field) =>
    !Number.isFinite(binding.bounds?.[field]) || binding.bounds[field] !== target.bounds?.[field]);
  if (Number(target.hwnd) !== Number(binding.targetHwnd) || changedBounds) {
    return { allowed: false, confirmable: false, requiresConfirmation: false, category: "target_changed", reason: "Target window changed since capture" };
  }

  const hits = resolveTargets(targetLocations(action), elements, target.focusedElement);
  const focused = target.focusedElement || {};
  if (
    target.password === true ||
    focused.isPassword === true ||
    hits.some(el => el?.isPassword === true) ||
    PASSWORD_PATTERN.test(String(focused.name || "")) ||
    hits.some(el => PASSWORD_PATTERN.test(String(el?.name || ""))) ||
    PASSWORD_PATTERN.test(String(action?.intent || ""))
  ) {
    return { allowed: false, confirmable: false, requiresConfirmation: false, category: "password_field", reason: "Password or credential field is never automated" };
  }

  const safety = action?.safetyDecision || null;
  if (safety && safety.decision === "blocked") {
    return { allowed: false, confirmable: false, requiresConfirmation: false, category: "model_blocked", reason: safety.explanation || "Blocked by safety policy" };
  }

  const digest = payloadDigest(action);
  const checkConfirmed = () => {
    if (!confirmedGrant || typeof confirmedGrant !== "object") return false;
    if (confirmedGrant.consumed === true) return false;
    if (confirmedGrant.clicked !== true) return false;
    if (Number.isFinite(confirmedGrant.expiresAt) && now > confirmedGrant.expiresAt) return false;
    return (
      confirmedGrant.userId === binding.userId &&
      confirmedGrant.turnId === binding.turnId &&
      Number(confirmedGrant.targetHwnd) === Number(binding.targetHwnd) &&
      confirmedGrant.snapshotId === binding.snapshotId &&
      confirmedGrant.action === action?.name &&
      confirmedGrant.payloadHash === digest
    );
  };

  // Model explicitly asked for confirmation
  if (safety && safety.decision === "require_confirmation") {
    if (checkConfirmed()) {
      return { allowed: true, confirmable: true, requiresConfirmation: true, category: "model_require_confirmation", safetyAcknowledgement: true, payloadHash: digest };
    }
    return {
      allowed: false,
      confirmable: true,
      requiresConfirmation: true,
      category: "model_require_confirmation",
      reason: safety.explanation || "Model requested user confirmation for this step",
      explanation: safety.explanation || "",
      payloadHash: digest,
    };
  }

  const labels = hits.filter(Boolean).flatMap(el => [
    ["tooltip", "window"].includes(String(el.type).toLowerCase()) ? "" : el.name || "",
    el.dialogText || "",
  ]).map(foldLabel);
  const shortcut = shortcutCategory(action);
  for (const rule of RISKY_PATTERNS) {
    if (rule.category === shortcut ||
        labels.some(label => rule.pattern.test(rule.except ? label.replace(rule.except, " ") : label))) {
      if (checkConfirmed()) {
        return { allowed: true, confirmable: true, requiresConfirmation: true, category: rule.category, safetyAcknowledgement: false, payloadHash: digest };
      }
      return {
        allowed: false,
        confirmable: true,
        requiresConfirmation: true,
        category: rule.category,
        reason: `Step matches protected category: ${rule.category}`,
        explanation: rule.explanation || action?.intent || `Confirm ${rule.category.replace(/_/g, " ")} step`,
        payloadHash: digest,
      };
    }
  }

  return { allowed: true, confirmable: false, requiresConfirmation: false, category: "allowed", safetyAcknowledgement: false, payloadHash: digest };
}

function createStepGrant({ binding, action, clicked, now = Date.now() }) {
  return {
    id: crypto.randomUUID(),
    userId: binding.userId,
    turnId: binding.turnId,
    targetHwnd: Number(binding.targetHwnd),
    snapshotId: binding.snapshotId,
    action: action.name,
    payloadHash: payloadDigest(action),
    clicked: clicked === true,
    consumed: false,
    expiresAt: now + GRANT_TTL_MS,
  };
}

function consumeStepGrant(grant) {
  if (!grant || grant.consumed) return false;
  grant.consumed = true;
  return true;
}

module.exports = {
  GRANT_TTL_MS,
  HARD_DENY_CATEGORIES,
  payloadDigest,
  elementAtCoords,
  targetLocations,
  resolveTargets,
  evaluateActionGate,
  createStepGrant,
  consumeStepGrant,
};
