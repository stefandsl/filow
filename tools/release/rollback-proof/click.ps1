param([string]$Button, [string]$Text, [int]$Seconds, [string]$Shot, [string]$Process = 'Filow')
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class Boxes {
  delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static void Click(IntPtr h) { PostMessage(h, 0x00F5, IntPtr.Zero, IntPtr.Zero); }
  public static IntPtr[] Of(int[] ids) {
    var all = new List<IntPtr>(); var want = new HashSet<int>(ids);
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); var s = new StringBuilder(64); GetClassName(h, s, 64);
      if (want.Contains((int)p) && IsWindowVisible(h) && s.ToString() == "#32770") all.Add(h); return true; }, IntPtr.Zero);
    return all.ToArray();
  }
}
'@
function Save-Screen {
  $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object Drawing.Bitmap $b.Width, $b.Height
  [Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size); $i.Save($Shot)
}
$all = [Windows.Automation.Condition]::TrueCondition
$seen = ''
$end = [DateTime]::UtcNow.AddSeconds($Seconds)
while ([DateTime]::UtcNow -lt $end) {
  try {
    $ids = [int[]]@(Get-Process $Process -ErrorAction SilentlyContinue | % Id)
    foreach ($h in [Boxes]::Of($ids)) {
      $d = [Windows.Automation.AutomationElement]::FromHandle($h)
      $parts = @($d.FindAll([Windows.Automation.TreeScope]::Descendants, $all))
      $seen = ($parts | % { "$($_.Current.ControlType.ProgrammaticName -replace 'ControlType.','')='$($_.Current.Name)'" }) -join '; '
      if (-not $seen.Contains($Text)) { continue }
      $can = @($parts | ? { $_.Current.NativeWindowHandle -ne 0 -and $_.Current.Name })
      $hit = @($can | ? { $_.Current.Name -eq $Button })[0]
      if (-not $hit) { continue }
      Start-Sleep -Milliseconds 500; Save-Screen
      "buttons: " + (($can | % { $_.Current.Name }) -join ', ')
      [Boxes]::Click([IntPtr]$hit.Current.NativeWindowHandle); "clicked $Button"; exit 0
    }
  } catch { $seen = "error: $_" }
  Start-Sleep -Milliseconds 400
}
Save-Screen; "not found; last seen: $seen"; exit 1
