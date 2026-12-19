param([string]$Button, [string]$Text, [int]$Seconds, [string]$Shot, [string]$Process = 'Filow')
. (Join-Path $PSScriptRoot 'boxes.ps1')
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
