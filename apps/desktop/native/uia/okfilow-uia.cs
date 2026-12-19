// OK Filow: the names and rectangles of what is visible on one display, read from Windows' own
// accessibility interfaces (UI Automation, and the desktop icon list through MSAA). It sends
// no key or mouse input, moves no window and changes no focus. Nothing leaves this process except one
// line of JSON per request on standard output, read by apps/desktop/okfilow-uia.js.
//
// Built at package time by native/uia/build.mjs with the C# compiler of the .NET Framework that ships
// with Windows (csc.exe, C# 5): no SDK, nothing downloaded, nothing compiled on the user's PC.
//
// One call into an app that does not answer can outlast the allowance (Windows ends it after its own
// timeout); okfilow-uia.js then stops asking and ends this process after 10 s.
//
// Protocol (one line in, one line out):
//   scan <x> <y> <width> <height> <budgetMs> <maxElements> <skip> [<front>]   the screens' rectangle in physical pixels;
//        skip: the window handles (decimal, comma separated, or "-") that are left out of the screenshot
//        too (OK Filow's own panel and overlays): they hide nothing and name nothing. Every other
//        window, the app's main window included, is in the picture and is read like any other.
//        front: the handle of the window that was in front when the question started (or "-"); its password
//        search goes first. Focus is never read: OK Filow's own panel may have it by now.
//   -> first {"passwords":{"rects":[[x,y,w,h],...],"covered":[[x,y,w,h],...],"front":"ok","held":""}}: every password field
//        of every window in the picture, at any depth (its own search, its own time); covered: the whole rectangle of
//        each window it cannot read (a program run as administrator), blacked out whole. held "timeout" or "failed":
//        the search of a window it can read did not end well (okfilow-mask.js then holds a picture that would leave
//        the PC). Then, after the walk:
//   -> {"ms":123,"partial":false,"elements":[["name","Button",x,y,w,h], ...]}   physical pixels, topmost window first
//        and, in a window, its open menus and dialogs first;
//        a password field and everything inside it is ["password field","Edit",x,y,w,h,1]: its own name and
//        value are never written (okfilow.js blacks these out of the screenshot). It is never left out for the
//        most elements asked for.
//   low <name,name...>   lowers the running programs with these names (this user, this session) from normal
//        or above-normal to below-normal priority, so speech recognition keeps its share of a small processor
//   normal   puts back exactly those
//   -> {"low":2} how many are lowered now, or {"normal":true}. Answered at once, also while a scan runs.
//   quit   (or the end of standard input: the app that started it is gone). Priorities are put back first.
// The first line it writes is {"ready":true}.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using System.Security.Principal;
using System.Threading;
using System.Windows.Automation;
using Accessibility;

[assembly: System.Reflection.AssemblyTitle("Filow screen names helper")]
[assembly: System.Reflection.AssemblyProduct("Filow")]

/** The programs whose priority is lowered, each with its process handle kept open: a reused process id is never touched. */
static class Priority {
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  const uint TOKEN_QUERY = 8;
  /** Each with the class it had. */
  static readonly List<KeyValuePair<Process, ProcessPriorityClass>> held = new List<KeyValuePair<Process, ProcessPriorityClass>>();
  static readonly object gate = new object();

  static bool Mine(Process p, Process self, SecurityIdentifier me) {
    if (p.Id == self.Id || p.SessionId != self.SessionId) return false;
    IntPtr token;
    if (!OpenProcessToken(p.Handle, TOKEN_QUERY, out token)) return false; // p.Handle stays open until Dispose
    try { using (var owner = new WindowsIdentity(token)) return me.Equals(owner.User); }
    finally { CloseHandle(token); }
  }

  public static int Low(string[] wanted) {
    lock (gate) {
      try {
        using (Process self = Process.GetCurrentProcess()) using (WindowsIdentity user = WindowsIdentity.GetCurrent())
          foreach (string name in wanted) foreach (Process p in Process.GetProcessesByName(name)) {
            bool keep = false;
            try {
              if (!Mine(p, self, user.User)) continue; // `finally` disposes it
              ProcessPriorityClass was = p.PriorityClass;
              if (was == ProcessPriorityClass.Normal || was == ProcessPriorityClass.AboveNormal) { // Ollama starts its runner above normal
                p.PriorityClass = ProcessPriorityClass.BelowNormal;
                held.RemoveAll(delegate(KeyValuePair<Process, ProcessPriorityClass> h) { if (h.Key.Id != p.Id) return false; h.Key.Dispose(); return true; });
                held.Add(new KeyValuePair<Process, ProcessPriorityClass>(p, was));
                keep = true;
              }
            } catch { } // denied, or just ended
            finally { if (!keep) p.Dispose(); }
          }
      } catch { }
      return held.Count;
    }
  }

  public static void Restore() {
    lock (gate) {
      foreach (KeyValuePair<Process, ProcessPriorityClass> h in held) {
        Process p = h.Key;
        try { p.Refresh(); if (!p.HasExited && p.PriorityClass == ProcessPriorityClass.BelowNormal) p.PriorityClass = h.Value; } catch { }
        p.Dispose();
      }
      held.Clear();
    }
  }
}

public static class OkfScan {
  struct RECT { public int L, T, R, B; }
  delegate bool EnumProc(IntPtr hwnd, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT v, int size);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  /** Only ever EM_GETPASSWORDCHAR: it reads the password character of an edit window, and changes nothing. */
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr w, IntPtr l, uint flags, uint ms, out IntPtr result);
  [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr hwnd, uint id, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out object acc);

  const int MAX_ELEMENTS = 2400, MAX_NODES = 2500, MAX_DEPTH = 12, DESKTOP_EXTRA_MS = 300;
  static readonly HashSet<string> TYPES = new HashSet<string>(new string[] { "Button", "ListItem", "DataItem", "TabItem", "MenuItem", "Edit", "Hyperlink", "CheckBox", "RadioButton", "ComboBox", "SplitButton", "TreeItem", "Text", "Group", "ToolBar", "Document", "Image", "Window", "Pane" });
  static readonly Regex SPACES = new Regex("\\s+");
  static CacheRequest cache;

  /** Physical pixels on every display, whatever its scaling. */
  static void Init() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { } // per monitor v2; older Windows: the call is missing
    cache = new CacheRequest();
    cache.Add(AutomationElement.NameProperty); cache.Add(AutomationElement.ControlTypeProperty);
    cache.Add(AutomationElement.BoundingRectangleProperty); cache.Add(AutomationElement.IsOffscreenProperty);
    cache.Add(AutomationElement.IsPasswordProperty);
    cache.Add(AutomationElement.NativeWindowHandleProperty); cache.Add(AutomationElement.ClassNameProperty);
    if (LEGACY_STATE != null) cache.Add(LEGACY_STATE);
  }

  /** What a password field is called in the list: never its own name. */
  const string PASSWORD = "password field";
  /** The MSAA state of the element as UI Automation gives it (LegacyIAccessible State, property 30096), when this Windows has it. */
  static readonly AutomationProperty LEGACY_STATE = Legacy();
  static AutomationProperty Legacy() { try { return AutomationProperty.LookupById(30096); } catch { return null; } }
  const long STATE_SYSTEM_PROTECTED = 0x20000000;
  const int GWL_STYLE = -16, ES_PASSWORD = 0x20;
  const uint EM_GETPASSWORDCHAR = 0xD2, SMTO_BLOCK_ABORTIFHUNG = 0x3, PASSWORD_CHAR_MS = 200;

  static bool IsPassword(object v) { return v is bool && (bool)v; }

  /**
   * A password field by any of three signals, as Windows has them for this element: UI Automation's
   * IsPassword, the MSAA state "protected", or, for a native edit window, the ES_PASSWORD style or a
   * password character (EM_GETPASSWORDCHAR only reads it). Never its value.
   */
  static bool Secret(AutomationElement e, bool cached, string type) {
    Func<AutomationProperty, object> get = delegate(AutomationProperty p) { return cached ? e.GetCachedPropertyValue(p) : e.GetCurrentPropertyValue(p); };
    if (IsPassword(get(AutomationElement.IsPasswordProperty))) return true;
    if (LEGACY_STATE != null) {
      try { object s = get(LEGACY_STATE); if ((s is int || s is uint || s is long) && (Convert.ToInt64(s) & STATE_SYSTEM_PROTECTED) != 0) return true; } catch { }
    }
    if (type != "Edit") return false;
    object handle = get(AutomationElement.NativeWindowHandleProperty);
    string cls = get(AutomationElement.ClassNameProperty) as string;
    if (!(handle is int) || (int)handle == 0 || cls == null || cls.IndexOf("edit", StringComparison.OrdinalIgnoreCase) < 0) return false;
    IntPtr h = new IntPtr((int)handle);
    if ((GetWindowLong(h, GWL_STYLE) & ES_PASSWORD) != 0) return true;
    IntPtr ch;
    return SendMessageTimeout(h, EM_GETPASSWORDCHAR, IntPtr.Zero, IntPtr.Zero, SMTO_BLOCK_ABORTIFHUNG, PASSWORD_CHAR_MS, out ch) != IntPtr.Zero && ch != IntPtr.Zero;
  }

  /** The password search of all windows together gets this long, apart from the walk's own allowance. */
  const int PASSWORD_MS = 1000;
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
  [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr token, int cls, out int value, int size, out int needed);
  const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000, TOKEN_QUERY = 8;
  const int TOKEN_ELEVATION = 20;

  /** Is this process (or the one that owns the window) run as administrator? Not known: counted as yes. */
  static bool ElevatedProcess(IntPtr process) {
    IntPtr token;
    if (!OpenProcessToken(process, TOKEN_QUERY, out token)) return true; // denied: a program above us
    try { int v, n; return !GetTokenInformation(token, TOKEN_ELEVATION, out v, 4, out n) || v != 0; }
    finally { CloseHandle(token); }
  }
  static bool Elevated(IntPtr window) {
    uint pid; GetWindowThreadProcessId(window, out pid);
    if (pid == 0) return true;
    IntPtr p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
    if (p == IntPtr.Zero) return true;
    try { return ElevatedProcess(p); } finally { CloseHandle(p); }
  }
  static readonly bool SELF_ELEVATED = ElevatedProcess(Process.GetCurrentProcess().Handle);
  const uint OBJID_CLIENT = 0xFFFFFFFC;
  static readonly Condition IS_PASSWORD = new PropertyCondition(AutomationElement.IsPasswordProperty, true);
  /** The search of an earlier scan that has not ended (an app that does not answer): no other starts until it ends. */
  static Thread searcher;

  class Search { public Win W; public readonly List<System.Windows.Rect> Found = new List<System.Windows.Rect>(); public volatile string State = "timeout"; public volatile bool Covered; }

  /** A native edit window with the ES_PASSWORD style, a password character, or the MSAA state "protected". */
  static bool SecretEdit(IntPtr h) {
    var cls = new StringBuilder(128); GetClassName(h, cls, 128);
    if (cls.ToString().IndexOf("edit", StringComparison.OrdinalIgnoreCase) < 0) return false;
    if ((GetWindowLong(h, GWL_STYLE) & ES_PASSWORD) != 0) return true;
    IntPtr ch;
    if (SendMessageTimeout(h, EM_GETPASSWORDCHAR, IntPtr.Zero, IntPtr.Zero, SMTO_BLOCK_ABORTIFHUNG, PASSWORD_CHAR_MS, out ch) != IntPtr.Zero && ch != IntPtr.Zero) return true;
    try {
      Guid iid = new Guid("618736E0-3C3D-11CF-810C-00AA00389B71"); object o;
      if (AccessibleObjectFromWindow(h, OBJID_CLIENT, ref iid, out o) != 0) return false;
      object s = ((IAccessible)o).get_accState(0);
      return (s is int || s is uint || s is long) && (Convert.ToInt64(s) & STATE_SYSTEM_PROTECTED) != 0;
    } catch { return false; }
  }

  /**
   * Every password field of one top-level window, at any depth: UI Automation's own search for IsPassword
   * (done in the app, no depth limit), and every native edit child window by its Win32 and MSAA signals.
   * Only rectangles, never a name or a value.
   */
  static void SearchWindow(Search s) {
    try {
      // a program run as administrator: a normal process reads little or nothing of it, so an empty answer
      // proves nothing; all of it is blacked out instead (Task Manager would otherwise hold every picture)
      if (Decide.Cover(SELF_ELEVATED, Elevated(s.W.H))) { s.Covered = true; s.State = "ok"; return; }
      AutomationElement root = AutomationElement.FromHandle(s.W.H);
      Action find = delegate() {
        foreach (AutomationElement e in root.FindAll(TreeScope.Descendants, IS_PASSWORD)) {
          try { if (!e.Current.IsOffscreen) s.Found.Add(e.Current.BoundingRectangle); } catch { } // gone meanwhile
        }
      };
      find();
      if (s.Found.Count == 0 && WEB_CLASSES.Contains(s.W.Cls)) {
        long id = s.W.H.ToInt64();
        string page = Decide.PageReady(delegate(out string key) { return PageState(root, id, out key); }, blankBefore, PAGE_TRIES, delegate() { Thread.Sleep(PAGE_WAIT_MS); });
        if (page == "timeout") { s.State = "timeout"; return; }
        if (page == "came") find(); // its page came in while we waited
      }
      var edits = new List<IntPtr>();
      EnumChildWindows(s.W.H, delegate(IntPtr h, IntPtr l) { if (IsWindowVisible(h)) edits.Add(h); return true; }, IntPtr.Zero);
      foreach (IntPtr h in edits) {
        RECT r;
        if (SecretEdit(h) && GetWindowRect(h, out r)) s.Found.Add(new System.Windows.Rect(r.L, r.T, r.R - r.L, r.B - r.T));
      }
      s.State = "ok";
    } catch { s.State = "failed"; }
  }

  /** Browser engines whose page a screen reader gets only some time after it first asks (Chromium, Edge, Electron, WebView2, Firefox). */
  static readonly HashSet<string> WEB_CLASSES = new HashSet<string>(new string[] { "Chrome_WidgetWin_0", "Chrome_WidgetWin_1", "MozillaWindowClass" });
  /**
   * Pages (a window and its document element's runtime id) that were empty after the wait in an earlier scan:
   * a blank page. A new page in the same window has a new document, so it is waited for again (Decide.PageReady).
   */
  static readonly HashSet<string> blankBefore = new HashSet<string>();
  const int PAGE_WAIT_MS = 150, PAGE_TRIES = 3;

  static string PageState(AutomationElement root, long id, out string page) {
    page = "";
    AutomationElement doc = root.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Document));
    if (doc == null) return "none";
    page = id + ":" + string.Join(".", Array.ConvertAll(doc.GetRuntimeId(), delegate(int v) { return v.ToString(CultureInfo.InvariantCulture); }));
    return TreeWalker.ControlViewWalker.GetFirstChild(doc) == null ? "empty" : "full";
  }

  /** The windows to search: in the picture, not OK Filow's own, not the desktop, and not searched yet; the one in front first. */
  static List<Search> ToSearch(HashSet<long> seen, long front, int sx, int sy, int sw, int sh, HashSet<long> skip) {
    var list = new List<Search>();
    foreach (Win w in Windows()) {
      long id = w.H.ToInt64();
      if (skip.Contains(id) || w.Cls == "Progman" || w.Cls == "WorkerW") continue;
      if (!(w.R.R > sx && w.R.L < sx + sw && w.R.B > sy && w.R.T < sy + sh)) continue;
      if (seen.Add(id)) list.Add(new Search { W = w });
    }
    list.Sort(delegate(Search a, Search b) { return (b.W.H.ToInt64() == front ? 1 : 0) - (a.W.H.ToInt64() == front ? 1 : 0); });
    return list;
  }

  /** The password search (Decide.Summary gives its JSON). It has its own time; the window list is read again after each round. */
  static string Passwords(long front, int sx, int sy, int sw, int sh, HashSet<long> skip) {
    var seen = new HashSet<long>();
    var clock = Stopwatch.StartNew();
    // One window after the other on a thread of its own (UI Automation fails when many windows are asked at
    // once), stopped at the end of its time. A window that opened meanwhile is searched in the next round;
    // one still not searched at the end stays a timeout.
    List<Search> searches = Decide.Rounds<Search>(
      delegate() { return ToSearch(seen, front, sx, sy, sw, sh, skip); },
      delegate(List<Search> fresh, int left) {
        var over = new bool[1];
        searcher = new Thread(delegate() { foreach (Search s in fresh) { lock (over) if (over[0] || stopWarm) return; SearchWindow(s); } });
        searcher.IsBackground = true;
        searcher.Start();
        if (searcher.Join(left) && !stopWarm) return true;
        lock (over) over[0] = true;
        return false;
      },
      delegate() { return (int)clock.ElapsedMilliseconds; },
      PASSWORD_MS, 3, searcher != null && searcher.IsAlive);
    var results = new List<WindowResult>();
    foreach (Search s in searches) {
      var r = new WindowResult { Id = s.W.H.ToInt64(), State = s.State, Covered = s.Covered, Window = new Box(s.W.R.L, s.W.R.T, s.W.R.R, s.W.R.B) };
      foreach (System.Windows.Rect f in s.Found.ToArray()) {
        if (f.IsEmpty || !(f.Width >= 1) || !(f.Height >= 1) || double.IsInfinity(f.Width) || double.IsInfinity(f.Height)) continue;
        r.Found.Add(new Box((int)Math.Floor(f.X), (int)Math.Floor(f.Y), (int)Math.Ceiling(f.Right), (int)Math.Ceiling(f.Bottom))); // rounded outwards
      }
      results.Add(r);
    }
    return Decide.Summary(results, front, new Box(sx, sy, sx + sw, sy + sh));
  }
  class Node { public AutomationElement E; public int Depth; public bool Secret; public bool Top; }

  class Win { public IntPtr H; public string Cls; public RECT R; }
  // Top-level windows a person can see, topmost first.
  static List<Win> Windows() {
    var list = new List<Win>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      int cloaked = 0; DwmGetWindowAttribute(h, 14, out cloaked, 4); if (cloaked != 0) return true;
      if ((GetWindowLong(h, -20) & 0x20) != 0) return true; // click-through overlays cover nothing a person can use
      // the frame a person sees (DWM), without the invisible resize borders that reach into the next screen
      RECT r; if (DwmGetWindowAttribute(h, 9, out r, 16) != 0 && !GetWindowRect(h, out r)) return true;
      if (r.R - r.L < 2 || r.B - r.T < 2) return true;
      var cls = new StringBuilder(128); GetClassName(h, cls, 128);
      list.Add(new Win { H = h, Cls = cls.ToString(), R = r });
      return true;
    }, IntPtr.Zero);
    return list;
  }

  static string Json(string s) {
    var b = new StringBuilder(s.Length + 8);
    foreach (char c in s) { if (c == '"' || c == '\\') { b.Append('\\').Append(c); } else if (c < ' ') { b.Append(' '); } else { b.Append(c); } }
    return b.ToString();
  }

  /**
   * The first password search after the helper starts, done at once with no question: UI Automation's first
   * calls are slow, and a blank browser page is learned here, so the first question does not hold for them.
   */
  static Thread warm;
  /** Set when a question comes: the first search stops after the window it is in, so the question does not wait for all. */
  static volatile bool stopWarm;
  const int WARM_WAIT_MS = 1100;

  static string Scan(int sx, int sy, int sw, int sh, int budget, int max, HashSet<long> skip, long front, Action<string> early) {
    if (warm != null) {
      // a question soon after the start waits a little for the first search (and its thread) to end
      var waited = Stopwatch.StartNew();
      stopWarm = true;
      warm.Join(WARM_WAIT_MS);
      Thread left = searcher;
      if (left != null) left.Join(Math.Max(0, WARM_WAIT_MS - (int)waited.ElapsedMilliseconds));
      stopWarm = false;
      warm = null;
    }
    // The password search first and on its own line, with its own time: it is known even when the walk below runs out of time.
    early("{\"passwords\":" + Passwords(front, sx, sy, sw, sh, skip) + "}");
    List<Win> wins = Windows();
    var clock = Stopwatch.StartNew();
    var above = new List<RECT>(); // the windows already walked: they cover what comes after
    var json = new StringBuilder("\"elements\":[");
    int count = 0, windowCells = 0; bool partial = false;
    List<Row> layers = null, rest = null; // the rows of the window that is walked
    Action<string, string, double, double, double, double, bool, bool> keep = delegate(string name, string type, double x, double y, double w, double h, bool secret, bool onTop) {
      List<Row> rows = onTop ? layers : rest;
      // a password field is always kept, whatever the most asked for: it is blacked out of the picture
      if (secret) { if (w < 1 || h < 1) return; }
      else if (count + rows.Count >= max || w < 6 || h < 6 || name == null) return;
      double cx = x + w / 2, cy = y + h / 2;
      if (secret) {
        // Any part on these screens, under a window or not: a window above may be see-through (an overlay
        // that covers the screen), and a field cut by a screen edge is masked on each screen.
        if (x + w <= sx || x >= sx + sw || y + h <= sy || y >= sy + sh) return;
      } else {
        if (cx < sx || cx >= sx + sw || cy < sy || cy >= sy + sh) return;
        foreach (RECT a in above) if (cx >= a.L && cx < a.R && cy >= a.T && cy < a.B) return;
      }
      string n = secret ? PASSWORD : SPACES.Replace(name.Trim(), " ");
      if (n.Length == 0) return;
      if (n.Length > 80) n = n.Substring(0, 80);
      if (!secret && type == "DataItem" && windowCells++ >= 200) return;
      // a password field's rectangle is rounded outwards: no pixel of it is left out
      int left = secret ? (int)Math.Floor(x) : (int)x, top = secret ? (int)Math.Floor(y) : (int)y;
      int width = secret ? (int)Math.Ceiling(x + w) - left : (int)w, height = secret ? (int)Math.Ceiling(y + h) - top : (int)h;
      rows.Add(new Row { Always = secret, Json = "[\"" + Json(n) + "\",\"" + type + "\"," + left + "," + top + "," + width + "," + height + (secret ? ",1]" : "]") });
    };
    foreach (Win win in wins) {
      windowCells = 0; layers = new List<Row>(); rest = new List<Row>();
      // OK Filow's panel and overlays are left out of the screenshot, so they hide nothing and name nothing here.
      if (skip.Contains(win.H.ToInt64())) continue;
      bool desktop = win.Cls == "Progman" || win.Cls == "WorkerW";
      bool onScreen = win.R.R > sx && win.R.L < sx + sw && win.R.B > sy && win.R.T < sy + sh;
      // The desktop is last and cheap (366 icons in 0.15 s measured): a window that used the whole
      // allowance does not cost the icons, which get a little time of their own.
      long allowance = desktop ? budget + DESKTOP_EXTRA_MS : budget;
      if (onScreen && clock.ElapsedMilliseconds >= allowance) partial = true;
      else if (onScreen) {
        try {
          AutomationElement root = AutomationElement.FromHandle(win.H);
          if (desktop) {
            // the desktop: its icons come from the list's own accessibility interface (UI Automation shows none on some PCs)
            AutomationElement lv = root.FindFirst(TreeScope.Descendants, new PropertyCondition(AutomationElement.ClassNameProperty, "SysListView32"));
            if (lv != null) {
              Guid iid = new Guid("618736E0-3C3D-11CF-810C-00AA00389B71"); object o;
              if (AccessibleObjectFromWindow(new IntPtr(lv.Current.NativeWindowHandle), 0xFFFFFFFC, ref iid, out o) == 0) {
                IAccessible a = (IAccessible)o; int n = Math.Min(a.accChildCount, 1500);
                for (int i = 1; i <= n; i++) {
                  if (clock.ElapsedMilliseconds >= allowance) { partial = true; break; }
                  try { int x, y, w, h; a.accLocation(out x, out y, out w, out h, i); keep(a.get_accName(i), "ListItem", x, y, w, h, false, false); } catch { }
                }
              }
            }
          } else {
            // breadth first with one cached read per node; a browser's tree can hold thousands of nodes.
            // What is in an open menu or dialog is read before the rest: the time and the nodes run out on the page below it.
            var queue = new Queue<Node>(); var first = new Queue<Node>();
            queue.Enqueue(new Node { E = root, Depth = 0, Secret = false });
            int seen = 0; bool stop = false;
            while (first.Count + queue.Count > 0 && !stop) {
              var pair = (first.Count > 0 ? first : queue).Dequeue();
              AutomationElement child = null;
              try { child = TreeWalker.ControlViewWalker.GetFirstChild(pair.E, cache); } catch { }
              while (child != null) {
                seen++;
                try {
                  var c = child.Cached; System.Windows.Rect r = c.BoundingRectangle;
                  if (!r.IsEmpty && !c.IsOffscreen) {
                    string type = c.ControlType.ProgrammaticName.Replace("ControlType.", "");
                    // a password field, and every edit or other part inside it, by its rectangle only
                    bool secret = pair.Secret || Secret(child, true, type);
                    bool onTop = pair.Top || Decide.Layer(type);
                    if (secret) keep(PASSWORD, type, r.X, r.Y, r.Width, r.Height, true, onTop);
                    else if (TYPES.Contains(type)) keep(c.Name, type, r.X, r.Y, r.Width, r.Height, false, onTop);
                    if (pair.Depth < MAX_DEPTH) (onTop ? first : queue).Enqueue(new Node { E = child, Depth = pair.Depth + 1, Secret = secret, Top = onTop });
                  }
                } catch { }
                if (seen >= MAX_NODES || clock.ElapsedMilliseconds >= budget) { partial = true; stop = true; break; }
                try { child = TreeWalker.ControlViewWalker.GetNextSibling(child, cache); } catch { child = null; }
              }
            }
          }
        } catch { }
      }
      foreach (Row row in Decide.Order(layers, rest, max - count)) { if (count++ > 0) json.Append(','); json.Append(row.Json); }
      // the desktop window spans every screen and covers nothing
      if (!desktop) above.Add(win.R);
    }
    return "{\"ms\":" + clock.ElapsedMilliseconds + ",\"partial\":" + (partial ? "true" : "false") + "," + json.ToString() + "]}";
  }

  public static int Main(string[] args) {
    Init();
    var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
    output.AutoFlush = true;
    output.NewLine = "\n";
    var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    Action<string> say = delegate(string text) { lock (output) { try { output.WriteLine(text); } catch (IOException) { } } };
    say("{\"ready\":true}");
    warm = new Thread(delegate() { try { Passwords(0, -32768, -32768, 65536, 65536, new HashSet<long>()); } catch { } });
    warm.IsBackground = true;
    warm.Start();
    // Lines are read apart from the scans: a scan that hangs in an app never keeps a priority down.
    var scans = new BlockingCollection<string>();
    var reader = new Thread(delegate() {
      try {
        while (true) {
          string line = input.ReadLine();
          if (line == null || line.Trim() == "quit") break;
          string[] p = line.Trim().Split(' ');
          if (p.Length == 2 && p[0] == "low" && Regex.IsMatch(p[1], "^[A-Za-z0-9_,-]{1,200}$")) say("{\"low\":" + Priority.Low(p[1].Split(',')) + "}");
          else if (p.Length == 1 && p[0] == "normal") { Priority.Restore(); say("{\"normal\":true}"); }
          else scans.Add(line);
        }
      } catch { } finally { Priority.Restore(); scans.CompleteAdding(); }
      Thread.Sleep(3000); // a scan that hangs does not outlive the app
      Environment.Exit(0);
    });
    reader.IsBackground = true;
    reader.Start();
    foreach (string line in scans.GetConsumingEnumerable()) {
      string[] a = line.Trim().Split(new char[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
      int[] n = new int[6];
      var skip = new HashSet<long>();
      bool ok = a.Length >= 8 && a.Length <= 9 && a[0] == "scan";
      long front = 0;
      if (ok && a.Length == 9 && a[8] != "-") ok = long.TryParse(a[8], NumberStyles.None, CultureInfo.InvariantCulture, out front);
      for (int i = 0; ok && i < 6; i++) ok = int.TryParse(a[i + 1], NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out n[i]);
      if (ok && a[7] != "-") foreach (string s in a[7].Split(',')) { long hw; if (long.TryParse(s, NumberStyles.None, CultureInfo.InvariantCulture, out hw)) skip.Add(hw); else ok = false; }
      if (!ok) { say("{\"error\":\"bad request\"}"); continue; }
      string reply = "{\"error\":\"scan failed\"}";
      try { reply = Scan(n[0], n[1], n[2], n[3], n[4], Math.Max(1, Math.Min(MAX_ELEMENTS, n[5])), skip, front, say); } catch { }
      say(reply);
    }
    return 0;
  }
}
