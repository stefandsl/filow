// "Look at my screen": one switch in the OK Filow panel. Its value lives in one place, the desktop
// settings (okFilow.seeScreen, apps/desktop/okfilow.js): "on" or "off" once the user has chosen,
// "auto" until then, which keeps what the setup for this computer picked (packages/core/src/profile.ts
// screenHelper: pictures on a PC that carries them, the user's words only on a modest one).
import { asksWhere } from "./ground";
import type { AskRoute } from "./outbound";

export type SeeChoice = "auto" | "on" | "off";
/** What the setup for this computer picked for answers on this PC; null until the server has said. */
export type LocalScreenMode = "picture" | "text" | "none" | null;

export const isSeeChoice = (v: unknown): v is SeeChoice => v === "auto" || v === "on" || v === "off";

/** Whether the next question takes the screen with it. */
export function seesScreen(choice: SeeChoice | undefined, route: AskRoute, local: LocalScreenMode): boolean {
  if (choice === "on") return true;
  if (choice === "off") return false;
  // Not chosen yet: online answers always had the screen; on this PC the setup decides.
  return route !== "local" || local !== "text";
}

/**
 * The eye (the button on the pill, its shortcut): it flips what the next question would do, and
 * from then on that is the user's own choice. So a click while the setup decides ("auto") closes
 * the eye for good when it was looking, and opens it when the setup had left it shut.
 */
export const eyeToggle = (choice: SeeChoice | undefined, route: AskRoute, local: LocalScreenMode): "on" | "off" => (seesScreen(choice, route, local) ? "off" : "on");

/**
 * Whether a screenshot taken for a question may still be used (sent with it, or sent again to find
 * the point). `took`: the question took one; `now`: the setting at this moment. Closing the eye in
 * between drops the picture: the question goes with the words only. Opening it changes nothing for
 * a question that was asked without the screen.
 */
export const stillSees = (took: boolean, now: SeeChoice | undefined): boolean => took && now !== "off";

/** Explicit screen references used to offer the picture helper for a screen question on Lite. */
export function asksAboutScreen(question: string): boolean {
  const text = question.normalize("NFKC").trim().replace(/[.!?。]+$/u, "").trimEnd();
  if (/\b(?:on (?:my|the|this) screen|this (?:window|dialog|page|error)|the error under|schermo|schermata|ecran)\b|на экране|画面/iu.test(text)) return true;
  // A short standalone request can refer to the display without naming it. Longer questions
  // need a concrete screen reference: "read this poem" and "what is this called in French?" do not.
  if (/^(?:what does this say|what am i looking at|read this for me|what should i do here)$/iu.test(text)) return true;
  if (/^(?:(?:che )?cosa dice questo|(?:che )?cosa sto guardando|leggimi questo|cosa faccio qui)$/iu.test(text)) return true;
  if (/^(?:что здесь написано|на что я смотрю|прочитай это|что это такое|что мне здесь делать)$/iu.test(text)) return true;
  if (/^(?:ce scrie aici|la ce mă uit|citește asta|ce este asta|ce fac aici)$/iu.test(text)) return true;
  if (/^(?:これは何ですか|ここには何と書いてありますか|これを読んで|これはどういう意味|ここで何をすればいい)$/u.test(text)) return true;
  if (/\b(?:(?:this|that) (?:document|file|warning|message|icon)|(?:click|row|column) here|(?:questo|questa) (?:file|documento|errore|icona|finestra|scritta)|(?:riga|colonna|clicco) qui)\b/iu.test(text)) return true;
  if (/(?:этот|эту|это) (?:файл|ошибку|значок|окно|сообщение)|(?:строку|столбец) здесь|здесь нажать/iu.test(text)) return true;
  if (/\b(?:(?:acest|această) (?:document|fișier|eroare|pictogramă|fereastră|mesaj)|(?:rând|coloană) aici)(?![\p{L}])/iu.test(text)) return true;
  if (/この(?:文書|エラー|アイコン|ウィンドウ|メッセージ)|ここに(?:行|列)を|ここをクリック/u.test(text)) return true;
  // A location question alone ("Where is Rome?") still works in words-only mode.
  return asksWhere(text) && /(?:\b(?:button|menu|tab|icon|field|toolbar|click|zoom|undo|pulsante|tasto|clic|scheda|campo|butonul|pictograma|meniul|bara de instrumente|fila|câmpul)\b|кнопк|вкладк|меню|панель инструментов|поле поиска|ボタン|メニュー|アイコン|ツールバー|タブ|検索欄)/iu.test(text);
}

/** The choice is offered once in the panel session, and only while the setup controls the eye. */
export function screenQuestionAction(route: AskRoute, local: LocalScreenMode, eye: SeeChoice | undefined, asked: boolean, resumed: boolean) {
  if (resumed || route !== "local" || (local !== "text" && local !== "none")) return "answer";
  if (eye === "off") return "explain";
  if (local === "text" && eye === "on") return "answer";
  return asked || eye === "on" ? "explain" : "offer";
}

/** What the request carries: the user's own choice, or nothing so the server keeps the setup's pick. */
export const askSees = (choice: SeeChoice | undefined): boolean | undefined => (choice === "on" ? true : choice === "off" ? false : undefined);

/** Looking at the screen is slow on this PC (why the setup left it off): said next to the switch, the user still chooses. */
export const slowToSee = (route: AskRoute, local: LocalScreenMode): boolean => route === "local" && local === "text";

/**
 * A yes given to the notice that said "no picture of your screen is sent" does not cover the screen.
 * `wordsOnly` lists the recipients whose yes was given that way (okFilow.askWordsOnly): with the
 * switch on, such a yes is withdrawn first, so the full notice is shown before a screenshot goes.
 */
export const screenYesMissing = (seeing: boolean, granted: boolean, wordsOnly: readonly string[] | undefined, recipientId: string): boolean =>
  seeing && granted && (wordsOnly ?? []).includes(recipientId);

/** The list after the user said yes to a notice: on it when that notice was the words-only one, off it when it named the screenshot. */
export function wordsOnlyAfterYes(wordsOnly: readonly string[] | undefined, recipientId: string, seeing: boolean): string[] {
  const rest = (wordsOnly ?? []).filter((id) => id !== recipientId);
  return seeing ? rest : [...rest, recipientId].slice(-20);
}

/** With the switch on and answers from online, pictures of the screen leave this PC with each question. */
export const screenLeaves = (sees: boolean, route: AskRoute): boolean => sees && route !== "local";
