param([int]$AppProcess)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$auto = [Windows.Automation.AutomationElement]
$scope = [Windows.Automation.TreeScope]
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class MenuInput {
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int X, Y; }
  [DllImport("user32.dll")] public static extern bool ScreenToClient(IntPtr hwnd, ref Point pt);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wp, IntPtr lp);
}
"@
function OwnedWindows {
  $auto::RootElement.FindAll($scope::Children, [Windows.Automation.PropertyCondition]::new($auto::ProcessIdProperty, $AppProcess))
}
function Named($element, $name) {
  $element.FindFirst($scope::Descendants, [Windows.Automation.PropertyCondition]::new($auto::NameProperty, $name))
}
foreach ($window in OwnedWindows) {
  $bar = $window.FindFirst($scope::Descendants, [Windows.Automation.PropertyCondition]::new($auto::ControlTypeProperty, [Windows.Automation.ControlType]::MenuBar))
  if ($bar) {
    $rect = (Named $bar 'Filow').Current.BoundingRectangle
    $point = New-Object MenuInput+Point
    $point.X = $rect.X + $rect.Width / 2
    $point.Y = $rect.Y + $rect.Height / 2
    $handle = [IntPtr]::new($window.Current.NativeWindowHandle)
    if (![MenuInput]::ScreenToClient($handle, [ref]$point)) { throw 'Missing Filow window' }
    $pos = [IntPtr]::new(($point.Y -shl 16) -bor $point.X)
    [void][MenuInput]::PostMessage($handle, 0x201, [IntPtr]::new(1), $pos)
    [void][MenuInput]::PostMessage($handle, 0x202, [IntPtr]::Zero, $pos)
    break
  }
}
foreach ($i in 1..30) {
  foreach ($window in OwnedWindows) {
    $item = Named $window 'Offline mode (local models only, no outbound requests)'
    if ($item) {
      $item.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Toggle()
      exit 0
    }
  }
  Start-Sleep -Milliseconds 100
}
throw 'Offline menu item unavailable'
