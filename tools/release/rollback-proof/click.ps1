param([string]$Button, [string]$Text, [int]$Seconds, [string]$Shot)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
function Save-Screen {
  $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object Drawing.Bitmap $b.Width, $b.Height
  [Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size); $i.Save($Shot)
}
$all = [Windows.Automation.Condition]::TrueCondition
$end = [DateTime]::UtcNow.AddSeconds($Seconds)
while ([DateTime]::UtcNow -lt $end) {
  $ids = @(Get-Process Filow -ErrorAction SilentlyContinue | % Id)
  foreach ($w in [Windows.Automation.AutomationElement]::RootElement.FindAll('Children', $all)) {
    try {
      if ($ids -notcontains $w.Current.ProcessId) { continue }
      $boxes = @($w) + @($w.FindAll('Children', $all) | ? { $_.Current.ClassName -eq '#32770' })
      foreach ($d in $boxes) {
        if ($d.Current.ClassName -ne '#32770') { continue }
        $parts = @($d.FindAll('Descendants', $all)); $names = @($parts | % { $_.Current.Name } | ? { $_ })
        if (-not ($names | ? { $_.Contains($Text) })) { continue }
        $hit = $parts | ? { $_.Current.Name -eq $Button -and $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' } | select -First 1
        if (-not $hit) { continue }
        Start-Sleep -Milliseconds 500; Save-Screen
        "buttons: " + (($parts | ? { $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' } | % { $_.Current.Name }) -join ', ')
        $hit.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke(); "clicked $Button"; exit 0
      }
    } catch { }
  }
  Start-Sleep -Milliseconds 400
}
Save-Screen; "not found"; exit 1
