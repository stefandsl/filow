param([string]$Shots, [int]$Seconds = 240)
# Clicks through Filow's setup window the way a user does, one picture for each page.
. (Join-Path $PSScriptRoot 'boxes.ps1')
$end = [DateTime]::UtcNow.AddSeconds($Seconds); $n = 0; $last = ''; $before = ''; $same = 0
while ([DateTime]::UtcNow -lt $end) {
  try {
    $ids = [int[]]@(Get-Process | ? { $_.ProcessName -ne 'Filow' -and $_.ProcessName -match '^(Filow-|installer|Un_|temp-Filow)' } | % Id)
    foreach ($h in [Boxes]::Of($ids)) {
      $parts = @([Windows.Automation.AutomationElement]::FromHandle($h).FindAll([Windows.Automation.TreeScope]::Descendants, $all))
      $can = @($parts | ? { $_.Current.NativeWindowHandle -ne 0 -and $_.Current.IsEnabled -and $_.Current.Name })
      $last = ($can | % { $_.Current.Name }) -join '; '
      $hit = $null; foreach ($b in 'I Agree', 'Next >', 'Install', 'Finish', 'OK', 'Yes') { if (-not $hit) { $hit = @($can | ? { ($_.Current.Name -replace '&', '') -eq $b })[0] } }
      if (-not $hit) { continue }
      $texts = ($parts | % { $_.Current.Name } | ? { $_ }) -join "; "; if ($texts -eq $before) { $same++ } else { $same = 0 }; $before = $texts; if ($same -ge 5) { "does not move on: $texts"; exit 1 }
      $n++; $Shot = Join-Path $Shots ("wizard-{0:d2}.png" -f $n); Save-Screen
      $name = $hit.Current.Name; "page $n : clicked $name"; $r = $hit.Current.BoundingRectangle; [Boxes]::Mouse($h, [int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2))
      if ($name -replace '&', '' -eq 'Finish') { exit 0 }
      if ($n -gt 14) { "too many pages: $last"; exit 1 }
      Start-Sleep -Milliseconds 1200
    }
  } catch { $last = "error: $_" }
  Start-Sleep -Milliseconds 400
}
$Shot = Join-Path $Shots 'wizard-stuck.png'; Save-Screen; "stuck; last seen: $last"; exit 1
