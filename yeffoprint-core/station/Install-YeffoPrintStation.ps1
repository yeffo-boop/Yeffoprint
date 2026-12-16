# YeffoPrint Station installer.
#
# Run the one line from the site's Print station page in PowerShell on
# the print computer. It sets $env:YP_STATION_KEY and pipes this file
# into Invoke-Expression. It:
#   1. stops the PowerShell station script (1.x) if it's running
#   2. downloads the YeffoPrint Station app (YeffoPrintStation.exe, 2.x)
#      into %LOCALAPPDATA%\YeffoPrint\Station
#   3. saves station.json (site + station key)
#   4. downloads SumatraPDF (free, silent PDF printing) if it isn't there
#   5. points the Startup shortcut at the app so it runs when you sign in
#   6. starts it
# Safe to run again: it replaces the app and key, keeps everything else.
# Downloading from PowerShell (and Unblock-File) means Windows doesn't show
# the "Windows protected your PC" screen for the unsigned app.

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
    Get-Process -Name 'YeffoPrintStation' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 500

    $app  = Invoke-RestMethod -Uri "$site/wp-json/yeffoprint-core/v1/station/app" -UseBasicParsing
    $exe  = Join-Path $dir 'YeffoPrintStation.exe'
    $part = "$exe.download"
    Write-Host "Downloading YeffoPrint Station $($app.version)..."
    Invoke-WebRequest -Uri $app.url -OutFile $part -UseBasicParsing
    $head = [IO.File]::ReadAllBytes($part)[0..1]
    if ($head[0] -ne 0x4D -or $head[1] -ne 0x5A) { Remove-Item -LiteralPath $part -Force; throw 'The download isn''t the station app. Try again in a few minutes.' }
    Move-Item -LiteralPath $part -Destination $exe -Force
    Unblock-File -LiteralPath $exe -ErrorAction SilentlyContinue

    # The PowerShell script stays on disk as a fallback but no longer starts.
    $oldScript = Join-Path $dir 'YeffoPrint-Station.ps1'
    if (Test-Path -LiteralPath $oldScript) {
        Write-Host 'The old PowerShell station is stopped; the app replaces it.'
    }

    $scanner = 'auto'
    $cfgPath = Join-Path $dir 'station.json'
    if (Test-Path -LiteralPath $cfgPath) {
        try { $prev = Get-Content -LiteralPath $cfgPath -Raw | ConvertFrom-Json; if ($prev.scanner) { $scanner = [string]$prev.scanner } } catch {}
    }
    @{ site = $site; key = $key; scanner = $scanner } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $dir 'station.json') -Encoding UTF8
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
    $shortcut.TargetPath       = $exe
    $shortcut.Arguments        = ''
    $shortcut.WorkingDirectory = $dir
    $shortcut.WindowStyle      = 1
    $shortcut.Description      = 'YeffoPrint Station: labels, packing slips, VersaWorks hot folders and scan-to-pack'
    $shortcut.Save()

    Start-Process -FilePath $exe -WorkingDirectory $dir
    Write-Host ''
    Write-Host 'Done. The YeffoPrint Station window is open (closing it keeps it running by the clock).'
    Write-Host 'It starts by itself when you sign in to Windows. Printers, hot folders and auto-buy are on the Print station page.'
    Remove-Item Env:\YP_STATION_KEY -ErrorAction SilentlyContinue
}
