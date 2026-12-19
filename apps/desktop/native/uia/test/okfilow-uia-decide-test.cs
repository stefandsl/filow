// Test program for okfilow-uia-decide.cs (okfilow-uia.test.ts builds and runs it; it is not shipped).
// One request per line on standard input, one answer per line on standard output. Boxes are l,t,r,b;
// a list of boxes is separated by "/" ("-" for none).
//   cover <self 0|1> <window 0|1|?>                 -> 1 or 0
//   page <state:page,...> <blank pages "/" or -> <tries>  -> <result> reads=<n> waits=<n> blank=<pages>
//   rounds <budget> <rounds> <busy 0|1> <lists "|"> <ends in time 1|0,...> <elapsed,...>  -> all=<ids> runs=<ids:left|...>
//   summary <front> <screens> <id:state:cover:window:found> ...  -> the JSON of Decide.Summary
//   layer <type>                                    -> 1 or 0
//   order <room> <top names ,> <rest names ,>       -> the names in the order sent ("-" for none, "!" marks one always kept)
using System;
using System.Collections.Generic;
using System.Linq;

static class DecideTest {
  static Box ToBox(string s) { var p = s.Split(',').Select(int.Parse).ToArray(); return new Box(p[0], p[1], p[2], p[3]); }
  static List<Box> ToBoxes(string s) { return s == "-" ? new List<Box>() : s.Split('/').Select(ToBox).ToList(); }
  static string Show(IEnumerable<Box> b) { var s = string.Join("/", b.Select(x => x.L + "," + x.T + "," + x.R + "," + x.B)); return s == "" ? "-" : s; }

  static List<Row> ToRows(string s) { return s == "-" ? new List<Row>() : s.Split(',').Select(x => new Row { Json = x, Always = x.EndsWith("!") }).ToList(); }

  static string Answer(string[] a) {
    switch (a[0]) {
      case "layer": return Decide.Layer(a[1]) ? "1" : "0";
      case "order": return string.Join(",", Decide.Order(ToRows(a[2]), ToRows(a[3]), int.Parse(a[1])).Select(x => x.Json));
      case "cover": return Decide.Cover(a[1] == "1", a[2] == "?" ? (bool?)null : a[2] == "1") ? "1" : "0";
      case "page": {
        var states = a[1].Split(',');
        var blank = new HashSet<string>(a[2] == "-" ? new string[0] : a[2].Split('/'));
        int reads = 0, waits = 0;
        string result = Decide.PageReady(delegate(out string page) {
          string[] s = states[Math.Min(reads, states.Length - 1)].Split(':'); reads++;
          page = s.Length > 1 ? s[1] : ""; return s[0];
        }, blank, int.Parse(a[3]), delegate() { waits++; });
        return result + " reads=" + reads + " waits=" + waits + " blank=" + string.Join("/", blank.OrderBy(x => x));
      }
      case "rounds": {
        var lists = a[4].Split('|').Select(x => x == "-" ? new List<string>() : x.Split(',').ToList()).ToList();
        var ends = a[5].Split(',');
        var elapsed = a[6].Split(',').Select(int.Parse).ToArray();
        int f = 0, r = 0, e = 0;
        var runs = new List<string>();
        List<string> all = Decide.Rounds<string>(
          delegate() { return f < lists.Count ? lists[f++] : new List<string>(); },
          delegate(List<string> list, int left) { runs.Add(string.Join(",", list) + ":" + left); return ends[Math.Min(r++, ends.Length - 1)] == "1"; },
          delegate() { return elapsed[Math.Min(e++, elapsed.Length - 1)]; },
          int.Parse(a[1]), int.Parse(a[2]), a[3] == "1");
        return "all=" + string.Join(",", all) + " runs=" + string.Join("|", runs);
      }
      case "summary": {
        var results = new List<WindowResult>();
        foreach (string w in a.Skip(3)) {
          var p = w.Split(':');
          results.Add(new WindowResult { Id = long.Parse(p[0]), State = p[1], Covered = p[2] == "1", Window = ToBox(p[3]), Found = ToBoxes(p[4]) });
        }
        return Decide.Summary(results, long.Parse(a[1]), ToBox(a[2]));
      }
    }
    return "bad request";
  }

  static int Main() {
    string line;
    while ((line = Console.ReadLine()) != null) {
      if (line.Trim() == "") continue;
      string reply;
      try { reply = Answer(line.Trim().Split(' ')); } catch (Exception ex) { reply = "error " + ex.GetType().Name; }
      Console.WriteLine(reply);
    }
    return 0;
  }
}
