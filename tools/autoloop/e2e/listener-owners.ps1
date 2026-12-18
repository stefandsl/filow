param([int]$WebPort, [int]$RelayPort, [int]$DebugPort)
$ErrorActionPreference = 'Stop'
$ports = @($WebPort, $RelayPort, $DebugPort) | Where-Object { $_ -gt 0 }
$rows = foreach ($listener in Get-NetTCPConnection -State Listen -LocalPort $ports -ErrorAction SilentlyContinue) {
    $owner = $listener.OwningProcess
    if ($listener.LocalPort -eq $WebPort) {
        $process = Get-CimInstance Win32_Process -Filter "ProcessId=$owner"
        if ($process.CommandLine -match '--utility-sub-type=node\.mojom\.NodeService\b') {
            $owner = $process.ParentProcessId
        }
    }
    [pscustomobject]@{ port = $listener.LocalPort; owner = $owner }
}
ConvertTo-Json -InputObject @($rows | Where-Object { $_ }) -Compress
