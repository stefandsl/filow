// OK Filow's screen names helper: the decisions of the password search, apart from Windows, so that tests
// can run them (okfilow-uia.test.ts compiles this file with a small test program). Built into the helper
// together with okfilow-uia.cs by build.mjs. C# 5: no newer syntax.
using System;
using System.Collections.Generic;
using System.Text;

/** A rectangle in physical pixels: left, top, right and bottom (right and bottom not included). */
public struct Box {
  public int L, T, R, B;
  public Box(int l, int t, int r, int b) { L = l; T = t; R = r; B = b; }
  public bool Empty { get { return R <= L || B <= T; } }
}

/** How the search of one top-level window went. */
public class WindowResult {
  public long Id;
  /** "ok", "timeout" or "failed". */
  public string State = "timeout";
  /**
   * A window that cannot be read (a program run as administrator): all of it is blacked out, never only what
   * other windows seem to leave visible: a window above may be see-through, and that cannot be read either.
   */
  public bool Covered;
  public Box Window;
  /** The password fields found in it, rounded outwards. */
  public List<Box> Found = new List<Box>();
}

public static class Decide {
  public const int MAX_BLANK_PAGES = 200;

  /** Is a window blacked out whole instead of read? Not when we run as administrator too; not known: yes. */
  public static bool Cover(bool selfElevated, bool? windowElevated) {
    if (selfElevated) return false;
    return windowElevated != false;
  }

  /** The state of a browser's page ("none", "empty" or "full") and the page it is ("" for none). */
  public delegate string PageRead(out string page);

  /**
   * A browser window whose page is still empty: the engine builds what a screen reader reads only after the
   * first request, so an empty page is asked again `tries` times. Returns "ready" (a page with content, no
   * page, or the same page empty in an earlier scan: a blank page), "came" (it came while we waited: search
   * again) or "timeout" (still empty: remembered as blank for the next scan).
   */
  public static string PageReady(PageRead read, HashSet<string> blankBefore, int tries, Action wait) {
    string page;
    string state = read(out page);
    if (state != "empty") return "ready";
    lock (blankBefore) if (blankBefore.Contains(page)) return "ready";
    for (int i = 0; i < tries && state == "empty"; i++) { wait(); state = read(out page); }
    if (state != "empty") return "came";
    lock (blankBefore) { if (blankBefore.Count >= MAX_BLANK_PAGES) blankBefore.Clear(); blankBefore.Add(page); }
    return "timeout";
  }

  /**
   * The rounds of the password search. `fresh()` gives the windows not searched yet (read again each time);
   * `run(windows, leftMs)` searches them and says whether it ended in time. A round starts only with time
   * left; after the last one, windows that opened meanwhile are added unsearched (their state stays a timeout).
   * Returns every window, searched or not.
   */
  public static List<T> Rounds<T>(Func<List<T>> fresh, Func<List<T>, int, bool> run, Func<int> elapsedMs, int budgetMs, int maxRounds, bool busy) {
    var all = new List<T>();
    for (int round = 0; round < maxRounds && !busy; round++) {
      List<T> list = fresh();
      all.AddRange(list);
      if (list.Count == 0) break;
      int left = budgetMs - elapsedMs();
      if (left <= 0) break;
      if (!run(list, left)) busy = true;
    }
    all.AddRange(fresh());
    return all;
  }

  static void Append(StringBuilder json, Box r, ref int n) {
    if (n++ > 0) json.Append(',');
    json.Append('[').Append(r.L).Append(',').Append(r.T).Append(',').Append(r.R - r.L).Append(',').Append(r.B - r.T).Append(']');
  }

  /**
   * The answer of the password search, as JSON: `rects` the fields found on these screens; `covered` the
   * whole rectangle (on these screens) of each window that cannot be read; `front` how the search of the window that was in front
   * went ("ok", "timeout", "failed"; "gone": not on these screens; "none": not given); `held` "timeout" or
   * "failed" when the search of a window it should read did not end well, else "".
   */
  public static string Summary(IList<WindowResult> results, long front, Box screens) {
    var rects = new StringBuilder();
    var covered = new StringBuilder();
    int n = 0, c = 0; string held = "", frontState = front == 0 ? "none" : "gone";
    foreach (WindowResult w in results) {
      string state = w.State;
      if (state != "ok") { if (held == "" || held == "timeout") held = state == "timeout" ? "timeout" : "failed"; if (w.Id == front) frontState = state; continue; }
      if (w.Id == front) frontState = "ok";
      if (w.Covered) {
        // all of the window, cut only to these screens
        Box all = new Box(Math.Max(w.Window.L, screens.L), Math.Max(w.Window.T, screens.T), Math.Min(w.Window.R, screens.R), Math.Min(w.Window.B, screens.B));
        if (!all.Empty) Append(covered, all, ref c);
        continue;
      }
      foreach (Box r in w.Found) {
        if (r.Empty) continue;
        if (r.R <= screens.L || r.L >= screens.R || r.B <= screens.T || r.T >= screens.B) continue; // off these screens
        Append(rects, r, ref n);
      }
    }
    return "{\"rects\":[" + rects + "],\"covered\":[" + covered + "],\"front\":\"" + frontState + "\",\"held\":\"" + held + "\"}";
  }
}
