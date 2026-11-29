# Sample the two indicator regions of the cursor display. Only timing leaves this process.
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type -ReferencedAssemblies System.Drawing,System.Windows.Forms -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Diagnostics;
using System.Windows.Forms;
using System.Runtime.InteropServices;
using System.Threading;
public class IndicatorPixels {
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  static bool HasInk(Bitmap frame, Graphics graphics, int x, int y) {
    graphics.CopyFromScreen(x, y, 0, 0, frame.Size);
    var data = frame.LockBits(new Rectangle(Point.Empty,frame.Size), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
    var bytes = new byte[data.Stride * data.Height];
    Marshal.Copy(data.Scan0, bytes, 0, bytes.Length);
    frame.UnlockBits(data);
    int ink = 0;
    for (int n=0; n<bytes.Length; n+=4) {
      if (Math.Abs(bytes[n]-215)<18 && Math.Abs(bytes[n+1]-59)<18 && Math.Abs(bytes[n+2]-235)<18 && ++ink >= 5) return true;
    }
    return false;
  }
  public static void Run() {
    SetProcessDPIAware();
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    using (var frame = new Bitmap(72, 96))
    using (var graphics = Graphics.FromImage(frame)) {
      Console.WriteLine("ready");
      string line;
      while ((line = Console.ReadLine()) != null) {
        var cursor = Cursor.Position;
        var bounds = Screen.FromPoint(cursor).Bounds;
        int topX = bounds.Left + bounds.Width / 2 - 36, topY = bounds.Top + 6;
        if (HasInk(frame, graphics, topX, topY) || HasInk(frame, graphics, cursor.X+8, cursor.Y+10))
          throw new Exception("Indicator ink already visible before key down");
        var timer = Stopwatch.StartNew();
        Console.WriteLine("armed");
        int limit = int.Parse(line);
        while (true) {
          cursor = Cursor.Position;
          if (Screen.FromPoint(cursor).Bounds != bounds) throw new Exception("Cursor changed display during sample");
          if (HasInk(frame, graphics, topX, topY) || HasInk(frame, graphics, cursor.X+8, cursor.Y+10)) {
            Console.WriteLine(timer.Elapsed.TotalMilliseconds.ToString("F2", System.Globalization.CultureInfo.InvariantCulture));
            break;
          }
          if (timer.ElapsedMilliseconds >= limit) { Console.WriteLine("none"); break; }
          Thread.Sleep(1);
        }
      }
    }
  }
}
"@
[IndicatorPixels]::Run()
