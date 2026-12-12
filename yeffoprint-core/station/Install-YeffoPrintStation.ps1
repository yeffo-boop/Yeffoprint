# YeffoPrint Station installer.
#
# Run the one line from the site's Print station page in PowerShell on
# the print computer. It sets $env:YP_STATION_KEY and pipes this file
# into Invoke-Expression. It:
#   1. puts YeffoPrint-Station.ps1 in %LOCALAPPDATA%\YeffoPrint\Station
#   2. saves station.json (site + station key)
#   3. downloads SumatraPDF (free, silent PDF printing) if it isn't there
#   4. adds a Startup shortcut so it runs when you sign in to Windows
#   5. starts it (look for the round "Y" icon by the clock)
# Safe to run again: it replaces the script and key, keeps everything else.

& {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    $site = '__YP_SITE__'
    $key  = $env:YP_STATION_KEY
    if (-not $key) { $key = Read-Host 'Paste the station key from the Print station page' }
    if (-not $key.StartsWith('yps_')) { throw 'That doesn''t look like a station key (it starts with yps_).' }

    $dir = Join-Path $env:LOCALAPPDATA 'YeffoPrint\Station'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    Write-Host "Installing YeffoPrint Station in $dir"

    # Stop a running copy first so the new one takes over.
    Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like '*YeffoPrint-Station.ps1*' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

    $script = Join-Path $dir 'YeffoPrint-Station.ps1'
    Invoke-WebRequest -Uri "$site/wp-json/yeffoprint-core/v1/station/script" -OutFile $script -UseBasicParsing
    Unblock-File -LiteralPath $script -ErrorAction SilentlyContinue

    @{ site = $site; key = $key } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $dir 'station.json') -Encoding UTF8
    # Only this Windows account can read the key.
    try { icacls (Join-Path $dir 'station.json') /inheritance:r /grant:r "$($env:USERNAME):F" | Out-Null } catch {}

    $sumatraDir = Join-Path $dir 'SumatraPDF'
    $haveSumatra = (Test-Path (Join-Path $env:ProgramFiles 'SumatraPDF\SumatraPDF.exe')) -or
        (Test-Path (Join-Path $env:LOCALAPPDATA 'SumatraPDF\SumatraPDF.exe')) -or
        (Get-ChildItem -Path $sumatraDir -Filter 'SumatraPDF*.exe' -ErrorAction SilentlyContinue)
    if (-not $haveSumatra) {
        Write-Host 'Downloading SumatraPDF (prints PDFs without a dialog)...'
        $url = 'https://www.sumatrapdfreader.org/dl/rel/3.6.1/SumatraPDF-3.6.1-64.zip'
        try {
            $page = Invoke-WebRequest -Uri 'https://www.sumatrapdfreader.org/download-free-pdf-viewer' -UseBasicParsing
            $m = [regex]::Match($page.Content, 'dl/rel/[0-9.]+/SumatraPDF-[0-9.]+-64\.zip')
            if ($m.Success) { $url = "https://www.sumatrapdfreader.org/$($m.Value)" }
        } catch {}
        $zip = Join-Path $env:TEMP 'SumatraPDF.zip'
        try {
            Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
            New-Item -ItemType Directory -Force -Path $sumatraDir | Out-Null
            Expand-Archive -LiteralPath $zip -DestinationPath $sumatraDir -Force
            Get-ChildItem -Path $sumatraDir -Filter 'SumatraPDF*.exe' | Select-Object -First 1 | ForEach-Object {
                if ($_.Name -ne 'SumatraPDF.exe') { Rename-Item -LiteralPath $_.FullName -NewName 'SumatraPDF.exe' }
            }
            Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue
        } catch {
            Write-Warning "Couldn't download SumatraPDF ($($_.Exception.Message)). Shipping labels need it: install it from sumatrapdfreader.org, then run this again. VersaWorks sheets work without it."
        }
    }

    $startup  = [Environment]::GetFolderPath('Startup')
    $shell    = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut((Join-Path $startup 'YeffoPrint Station.lnk'))
    $shortcut.TargetPath       = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $shortcut.Arguments        = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`""
    $shortcut.WorkingDirectory = $dir
    $shortcut.WindowStyle      = 7
    $shortcut.Description      = 'YeffoPrint Station: shipping labels and VersaWorks hot folders'
    $shortcut.Save()

    Start-Process -FilePath $shortcut.TargetPath -ArgumentList $shortcut.Arguments -WorkingDirectory $dir -WindowStyle Hidden
    Write-Host ''
    Write-Host 'Done. YeffoPrint Station is running (the round "Y" icon by the clock; it may be under the ^ arrow).'
    Write-Host 'It starts by itself when you sign in to Windows. Pick the label printer and hot folders on the Print station page.'
    Remove-Item Env:\YP_STATION_KEY -ErrorAction SilentlyContinue
}
