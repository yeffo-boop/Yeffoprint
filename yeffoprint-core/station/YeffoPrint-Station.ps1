#Requires -Version 5.1
<#
.SYNOPSIS
    YeffoPrint Station: runs in the Windows tray on the print computer.

.DESCRIPTION
    Direct request: "Is there a powershell script or a small windows app
    that can run all the time rather than relying on chrome kiosk mode?
    Can it help with versaworks hot printing?" (Jeff picked one
    PowerShell station script.)

    Every few seconds it asks yeffodesign.com for print jobs:
      - Shipping labels and customs invoices ("Send to label printer"
        on a phone) print on the label printer picked on the site's
        Print station page, through SumatraPDF (silent, no dialog).
      - Sheet PDFs ("Send to printer" in the Production view) go into
        the VersaWorks hot folder set for that material on the same
        page. The file lands as .part and is renamed when complete, so
        VersaWorks never picks up half a file.
      - Packing slips: when an order is paid the site queues a slip;
        this draws it at 4x6 and prints it on the slip printer picked
        on the page (or the label printer). No separate script, API key
        or folder (direct request 2026-12-16: "can it not just all be
        together?").

    Every setting lives on the Print station page; this computer only
    keeps station.json (site + station key). The script updates itself
    from the site once an hour.

    Install: run the one line shown on the Print station page in
    PowerShell. It puts this in %LOCALAPPDATA%\YeffoPrint\Station and
    adds it to Startup.
#>

[CmdletBinding()]
param(
    # Run one check and exit, logging to the console (for testing).
    [switch]$Once
)

$ErrorActionPreference = 'Stop'
# Windows PowerShell's progress bar makes big downloads crawl.
$ProgressPreference = 'SilentlyContinue'
$StationVersion = '1.1.0'

[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$Here       = Split-Path -Parent $MyInvocation.MyCommand.Path
$ScriptPath = $MyInvocation.MyCommand.Path
$ConfigPath = Join-Path $Here 'station.json'
$LogPath    = Join-Path $Here 'station.log'
$WorkDir    = Join-Path $Here 'work'

# ---------------------------------------------------------------------
# Log
# ---------------------------------------------------------------------

function Write-Log {
    param([string]$Message, [string]$Level = 'INFO')
    $line = '{0} [{1}] {2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Level, $Message
    try {
        if ((Test-Path $LogPath) -and (Get-Item $LogPath).Length -gt 1MB) {
            Move-Item $LogPath "$LogPath.old" -Force
        }
        Add-Content -Path $LogPath -Value $line -Encoding UTF8
    } catch {}
    if ($Once) { Write-Host $line }
}

# ---------------------------------------------------------------------
# Config (site + key only; everything else comes from the site)
# ---------------------------------------------------------------------

if (-not (Test-Path $ConfigPath)) {
    Write-Log "No station.json next to the script. Run the install line from the Print station page." 'ERROR'
    if (-not $Once) {
        Add-Type -AssemblyName System.Windows.Forms
        [System.Windows.Forms.MessageBox]::Show('YeffoPrint Station isn''t set up. Run the install line from the Print station page.', 'YeffoPrint Station') | Out-Null
    }
    exit 1
}
$Config  = Get-Content $ConfigPath -Raw | ConvertFrom-Json
$SiteUrl = ([string]$Config.site).TrimEnd('/')
$Api     = "$SiteUrl/wp-json/yeffoprint-core/v1"
$Headers = @{ 'X-YP-Station-Key' = [string]$Config.key; 'X-YP-Station-Version' = $StationVersion }

New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null

# ---------------------------------------------------------------------
# Site calls
# ---------------------------------------------------------------------

function Invoke-Site {
    param([string]$Path, [string]$Method = 'GET', $Body = $null)
    $req = @{ Uri = "$Api/$Path"; Method = $Method; Headers = $Headers; UseBasicParsing = $true; TimeoutSec = 30 }
    if ($null -ne $Body) {
        $req.Body        = [Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Depth 6 -Compress))
        $req.ContentType = 'application/json; charset=utf-8'
    }
    Invoke-RestMethod @req
}

function Set-JobStatus {
    param($Job, [string]$Status, [string]$Note = '')
    try {
        Invoke-Site -Path "admin/next/print-queue/$($Job.id)" -Method POST -Body @{ status = $Status; note = $Note } | Out-Null
    } catch {
        Write-Log "Couldn't mark job $($Job.id) $Status`: $($_.Exception.Message)" 'ERROR'
    }
}

function Get-JobFile {
    param($Job)
    $out = Join-Path $WorkDir ("job-{0}.pdf" -f $Job.id)
    Invoke-WebRequest -Uri "$Api/admin/next/print-queue/$($Job.id)/file" -Headers $Headers -OutFile $out -UseBasicParsing -TimeoutSec 600
    $head = New-Object byte[] 4
    $fs = [IO.File]::OpenRead($out)
    try { [void]$fs.Read($head, 0, 4) } finally { $fs.Dispose() }
    if ([Text.Encoding]::ASCII.GetString($head) -ne '%PDF') {
        Remove-Item $out -Force -ErrorAction SilentlyContinue
        throw 'The site didn''t send a PDF.'
    }
    $out
}

# Join-Path that skips a missing base folder instead of throwing.
function Join-Safe {
    param([string]$Base, [string]$Child)
    if ([string]::IsNullOrEmpty($Base)) { return $null }
    Join-Path $Base $Child
}

# ---------------------------------------------------------------------
# Printing (SumatraPDF, silent)
# ---------------------------------------------------------------------

function Find-Sumatra {
    $places = @(
        (Join-Path $Here 'SumatraPDF\SumatraPDF.exe'),
        (Join-Path $Here 'SumatraPDF.exe'),
        (Join-Safe $env:ProgramFiles 'SumatraPDF\SumatraPDF.exe'),
        (Join-Safe ${env:ProgramFiles(x86)} 'SumatraPDF\SumatraPDF.exe'),
        (Join-Safe $env:LOCALAPPDATA 'SumatraPDF\SumatraPDF.exe')
    )
    foreach ($p in $places) { if ($p -and (Test-Path $p)) { return $p } }
    Get-ChildItem -Path (Join-Path $Here 'SumatraPDF') -Filter 'SumatraPDF*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
}

function Get-PrinterNames {
    try { return @(Get-Printer -ErrorAction Stop | Select-Object -ExpandProperty Name) } catch {}
    try {
        Add-Type -AssemblyName System.Drawing
        return @([System.Drawing.Printing.PrinterSettings]::InstalledPrinters)
    } catch { return @() }
}

function Get-DefaultPrinter {
    try {
        Add-Type -AssemblyName System.Drawing
        (New-Object System.Drawing.Printing.PrinterSettings).PrinterName
    } catch { '' }
}

function Send-ToLabelPrinter {
    param([string]$Pdf, [string]$Printer)
    $sumatra = Find-Sumatra
    if (-not $sumatra) { throw 'SumatraPDF isn''t installed on the print computer. Run the install line again.' }
    if ((Get-PrinterNames) -notcontains $Printer) { throw "Printer '$Printer' isn't on this computer." }
    $p = Start-Process -FilePath $sumatra -ArgumentList @('-print-to', "`"$Printer`"", '-print-settings', '"fit"', '-silent', '-exit-when-done', "`"$Pdf`"") -PassThru -WindowStyle Hidden
    if (-not $p.WaitForExit(60000)) {
        try { $p.Kill() } catch {}
        throw 'SumatraPDF took too long to print.'
    }
}

# ---------------------------------------------------------------------
# VersaWorks hot folders
# ---------------------------------------------------------------------

function Get-HotFolder {
    param($Setup, [string]$Material)
    $folders = $Setup.hot_folders
    if ($folders) {
        foreach ($prop in $folders.PSObject.Properties) {
            if ($prop.Name -ieq $Material -and $prop.Value) { return [string]$prop.Value }
        }
    }
    [string]$Setup.default_hot_folder
}

function Send-ToHotFolder {
    param([string]$Pdf, [string]$Folder, [string]$FileName)
    if (-not (Test-Path -LiteralPath $Folder -PathType Container)) {
        throw "Hot folder '$Folder' isn't on this computer."
    }
    $name = ($FileName -replace '[\\/:*?"<>|]', '-')
    if (-not $name.ToLower().EndsWith('.pdf')) { $name += '.pdf' }
    $base = [IO.Path]::GetFileNameWithoutExtension($name)
    $dest = Join-Path $Folder $name
    $n = 2
    while (Test-Path -LiteralPath $dest) {
        $dest = Join-Path $Folder ("{0}-{1}.pdf" -f $base, $n)
        $n++
    }
    # Copy as .part, then rename: VersaWorks only sees the finished PDF.
    $part = "$dest.part"
    Copy-Item -LiteralPath $Pdf -Destination $part -Force
    Rename-Item -LiteralPath $part -NewName ([IO.Path]::GetFileName($dest))
    $dest
}

# ---------------------------------------------------------------------
# Packing slips (4x6, drawn here with GDI+ from lines the site sends)
# ---------------------------------------------------------------------

# Station 1.0.0 ran tools/packing-slips as a second script. If one was
# left running by an older copy, stop it so slips never print twice.
function Stop-OldSlipScript {
    try {
        Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" -ErrorAction Stop |
            Where-Object { $_.CommandLine -like '*YeffoPrint-PackingSlips.ps1*' } |
            ForEach-Object {
                Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
                Write-Log 'Stopped the old packing slip script (slips print from the station now).'
            }
    } catch {}
}

function Get-SlipFont {
    param([string]$Style)
    switch ($Style) {
        'brand'       { New-Object System.Drawing.Font('Segoe UI', 13,   [System.Drawing.FontStyle]::Bold) }
        'kicker'      { New-Object System.Drawing.Font('Segoe UI', 8,    [System.Drawing.FontStyle]::Regular) }
        'label'       { New-Object System.Drawing.Font('Segoe UI', 8.5,  [System.Drawing.FontStyle]::Bold) }
        'item'        { New-Object System.Drawing.Font('Segoe UI', 10.5, [System.Drawing.FontStyle]::Bold) }
        'variant'     { New-Object System.Drawing.Font('Segoe UI', 9,    [System.Drawing.FontStyle]::Bold) }
        'field-label' { New-Object System.Drawing.Font('Segoe UI', 9,    [System.Drawing.FontStyle]::Bold) }
        'field-value' { New-Object System.Drawing.Font('Segoe UI', 9,    [System.Drawing.FontStyle]::Regular) }
        'bold'        { New-Object System.Drawing.Font('Segoe UI', 9.5,  [System.Drawing.FontStyle]::Bold) }
        'footer'      { New-Object System.Drawing.Font('Segoe UI', 7.5,  [System.Drawing.FontStyle]::Italic) }
        default       { New-Object System.Drawing.Font('Segoe UI', 9.5,  [System.Drawing.FontStyle]::Regular) }
    }
}

function Send-PackingSlip {
    param([object[]]$Lines, [string]$Printer)
    Add-Type -AssemblyName System.Drawing
    if ((Get-PrinterNames) -notcontains $Printer) { throw "Printer '$Printer' isn't on this computer." }
    $doc = New-Object System.Drawing.Printing.PrintDocument
    $doc.PrinterSettings.PrinterName = $Printer
    $doc.DocumentName = 'YeffoPrint packing slip'
    # 4x6 in hundredths of an inch, small margins.
    $doc.DefaultPageSettings.PaperSize = New-Object System.Drawing.Printing.PaperSize('4x6 Packing Slip', 400, 600)
    $doc.DefaultPageSettings.Margins   = New-Object System.Drawing.Printing.Margins(18, 18, 18, 18)
    $doc.DefaultPageSettings.Landscape = $false
    $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController

    $script:SlipLines = $Lines
    $script:SlipNext  = 0
    $doc.add_PrintPage({
        param($sender, $e)
        $b = $e.MarginBounds
        $y = [float]$b.Top
        $gap = 3.0
        $indentUnit = 14.0
        $labelCol = 78.0
        while ($script:SlipNext -lt $script:SlipLines.Count) {
            $line = $script:SlipLines[$script:SlipNext]
            $style = [string]$line.style
            if ($style -eq 'rule') {
                $y += 5
                $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 1)
                $e.Graphics.DrawLine($pen, $b.Left, $y, $b.Right, $y)
                $pen.Dispose()
                $y += 7
                $script:SlipNext++
                continue
            }
            if ($style -eq 'space') { $y += 6; $script:SlipNext++; continue }

            $x = $b.Left + ([int]$line.indent * $indentUnit)
            $w = $b.Right - $x
            if ($style -eq 'field') {
                $lf = Get-SlipFont 'field-label'
                $vf = Get-SlipFont 'field-value'
                $vx = $x + $labelCol
                $lt = '{0}:' -f $line.text
                $lh = $e.Graphics.MeasureString($lt, $lf, [int]$labelCol).Height
                $vh = $e.Graphics.MeasureString([string]$line.value, $vf, [int]($b.Right - $vx)).Height
                $h = [Math]::Max($lh, $vh) + $gap
                if (($y + $h) -gt $b.Bottom) { $lf.Dispose(); $vf.Dispose(); break }
                $e.Graphics.DrawString($lt, $lf, [System.Drawing.Brushes]::Black, (New-Object System.Drawing.RectangleF($x, $y, $labelCol, 1000)))
                $e.Graphics.DrawString([string]$line.value, $vf, [System.Drawing.Brushes]::Black, (New-Object System.Drawing.RectangleF($vx, $y, ($b.Right - $vx), 1000)))
                $y += $h
                $lf.Dispose(); $vf.Dispose()
                $script:SlipNext++
                continue
            }
            $font = Get-SlipFont $style
            if ([string]$line.right) {
                $far = New-Object System.Drawing.StringFormat
                $far.Alignment = [System.Drawing.StringAlignment]::Far
                $lh = $e.Graphics.MeasureString([string]$line.text, $font, [int]($w * 0.68)).Height
                $rh = $e.Graphics.MeasureString([string]$line.right, $font, [int]$w, $far).Height
                $h = [Math]::Max($lh, $rh) + $gap
                if (($y + $h) -gt $b.Bottom) { $font.Dispose(); break }
                $e.Graphics.DrawString([string]$line.text, $font, [System.Drawing.Brushes]::Black, (New-Object System.Drawing.RectangleF($x, $y, ($w * 0.68), 1000)))
                $e.Graphics.DrawString([string]$line.right, $font, [System.Drawing.Brushes]::Black, (New-Object System.Drawing.RectangleF($x, $y, $w, 1000)), $far)
            } else {
                $h = $e.Graphics.MeasureString([string]$line.text, $font, [int]$w).Height + $gap
                if (($y + $h) -gt $b.Bottom) { $font.Dispose(); break }
                $e.Graphics.DrawString([string]$line.text, $font, [System.Drawing.Brushes]::Black, (New-Object System.Drawing.RectangleF($x, $y, $w, 1000)))
            }
            $y += $h
            $font.Dispose()
            $script:SlipNext++
        }
        $e.HasMorePages = $script:SlipNext -lt $script:SlipLines.Count
    })
    try { $doc.Print() } finally { $doc.Dispose() }
}

function Get-SlipPrinter {
    param($Setup)
    if ($Setup.slip_printer) { return [string]$Setup.slip_printer }
    if ($Setup.label_printer) { return [string]$Setup.label_printer }
    Get-DefaultPrinter
}

# ---------------------------------------------------------------------
# One check
# ---------------------------------------------------------------------

$script:Setup      = $null
$script:LastReport = [datetime]::MinValue
$script:LastUpdate = Get-Date
$script:Online     = $false
$script:LastError  = ''
$script:Paused     = $false
$script:Notify     = $null

function Show-Note {
    param([string]$Text, [string]$Kind = 'Info')
    if ($script:Notify) {
        $script:Notify.ShowBalloonTip(4000, 'YeffoPrint Station', $Text, [System.Windows.Forms.ToolTipIcon]::$Kind)
    }
}

function Send-Report {
    $folders = @{}
    if ($script:Setup) {
        if ($script:Setup.hot_folders) {
            foreach ($prop in $script:Setup.hot_folders.PSObject.Properties) {
                if ($prop.Value) { $folders[[string]$prop.Value] = [bool](Test-Path -LiteralPath ([string]$prop.Value) -PathType Container) }
            }
        }
        if ($script:Setup.default_hot_folder) {
            $folders[[string]$script:Setup.default_hot_folder] = [bool](Test-Path -LiteralPath ([string]$script:Setup.default_hot_folder) -PathType Container)
        }
    }
    $r = Invoke-Site -Path 'admin/next/print-queue/station' -Method POST -Body @{
        computer        = $env:COMPUTERNAME
        version         = $StationVersion
        printers        = @(Get-PrinterNames)
        default_printer = Get-DefaultPrinter
        pdf_printer     = [bool](Find-Sumatra)
        folders         = $folders
        packing_slips   = $(if ($script:Setup -and $script:Setup.print_slips) { 'built in' } else { 'off' })
    }
    if ($r.setup) { $script:Setup = $r.setup }
    $script:LastReport = Get-Date
}

function Invoke-Job {
    param($Job)
    $pdf = $null
    try {
        if ($Job.kind -eq 'slip') {
            $printer = Get-SlipPrinter -Setup $script:Setup
            if (-not $printer) { throw 'No packing slip printer is picked on the Print station page.' }
            $slip = Invoke-Site -Path "admin/next/print-queue/$($Job.id)/slip"
            Send-PackingSlip -Lines @($slip.lines) -Printer $printer
            Set-JobStatus -Job $Job -Status 'printed'
            Write-Log ("Packing slip for order {0} -> {1}" -f $Job.number, $printer)
        } elseif ($Job.kind -eq 'sheet') {
            $folder = Get-HotFolder -Setup $script:Setup -Material ([string]$Job.material)
            if (-not $folder) { throw ("No VersaWorks hot folder is set for {0}." -f $(if ($Job.material) { $Job.material } else { 'this material' })) }
            $pdf  = Get-JobFile -Job $Job
            $dest = Send-ToHotFolder -Pdf $pdf -Folder $folder -FileName ([string]$Job.filename)
            Set-JobStatus -Job $Job -Status 'printed'
            Write-Log ("Order {0} {1} sheet -> {2}" -f $Job.number, $Job.material, $dest)
            Show-Note ("Order {0}: {1} sheet sent to VersaWorks." -f $Job.number, $Job.material)
        } else {
            $printer = [string]$script:Setup.label_printer
            if (-not $printer) { throw 'No label printer is picked on the Print station page.' }
            $pdf = Get-JobFile -Job $Job
            Send-ToLabelPrinter -Pdf $pdf -Printer $printer
            Set-JobStatus -Job $Job -Status 'printed'
            $what = if ($Job.kind -eq 'invoice') { 'Customs invoice' } else { 'Shipping label' }
            Write-Log ("{0} for order {1} -> {2}" -f $what, $Job.number, $printer)
        }
    } catch {
        $msg = $_.Exception.Message
        Write-Log ("Job {0} (order {1}, {2}) failed: {3}" -f $Job.id, $Job.number, $Job.kind, $msg) 'ERROR'
        Set-JobStatus -Job $Job -Status 'failed' -Note $msg
        Show-Note ("Order {0} didn't print: {1}" -f $Job.number, $msg) 'Warning'
    } finally {
        if ($pdf) { Remove-Item -LiteralPath $pdf -Force -ErrorAction SilentlyContinue }
    }
}

function Test-ForUpdate {
    try {
        $tmp = Join-Path $WorkDir 'update.ps1'
        Invoke-WebRequest -Uri "$Api/station/script" -OutFile $tmp -UseBasicParsing -TimeoutSec 60
        $new = Get-Content -LiteralPath $tmp -Raw
        $old = Get-Content -LiteralPath $ScriptPath -Raw
        if ($new -and $new.Contains('YeffoPrint Station') -and $new.Trim() -ne $old.Trim()) {
            Copy-Item -LiteralPath $tmp -Destination $ScriptPath -Force
            Write-Log 'Downloaded a newer station script, restarting.'
            return $true
        }
    } catch {
        Write-Log "Update check failed: $($_.Exception.Message)" 'WARN'
    }
    $false
}

function Invoke-Check {
    if ($script:Paused) { return }
    try {
        $data = Invoke-Site -Path 'admin/next/print-queue'
        $script:Setup = $data.setup
        if (-not $script:Online) { Write-Log "Connected to $SiteUrl." }
        $script:Online = $true
        $script:LastError = ''
        if (((Get-Date) - $script:LastReport).TotalMinutes -ge 5) {
            # A report that fails must never hold up printing.
            try { Send-Report } catch { $script:LastReport = Get-Date; Write-Log "Report failed: $($_.Exception.Message)" 'WARN' }
            if ($script:Setup.print_slips) { Stop-OldSlipScript }
        }
        foreach ($job in @($data.jobs)) {
            if ($job) { Invoke-Job -Job $job }
        }
    } catch {
        $msg = $_.Exception.Message
        if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) {
            $msg = 'The station key was replaced. Run the install line from the Print station page again.'
        }
        if ($msg -ne $script:LastError) { Write-Log "Can't reach the site: $msg" 'ERROR' }
        $script:LastError = $msg
        $script:Online = $false
    }
}

# ---------------------------------------------------------------------
# Run
# ---------------------------------------------------------------------

if ($Once) {
    Invoke-Check
    exit 0
}

# One station per computer (a restart after an update waits for the old one).
$mutex = New-Object System.Threading.Mutex($false, 'Local\YeffoPrintStation')
if (-not $mutex.WaitOne(30000)) { exit 0 }

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

function New-TrayIcon {
    param([System.Drawing.Color]$Color)
    $bmp = New-Object System.Drawing.Bitmap 16, 16
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $g.Clear([System.Drawing.Color]::Transparent)
    $g.FillEllipse((New-Object System.Drawing.SolidBrush $Color), 1, 1, 14, 14)
    $font = New-Object System.Drawing.Font('Segoe UI', 7, [System.Drawing.FontStyle]::Bold)
    $g.DrawString('Y', $font, [System.Drawing.Brushes]::White, 2.5, 1.5)
    $g.Dispose()
    [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}

$IconOn     = New-TrayIcon ([System.Drawing.Color]::FromArgb(0, 168, 214))
$IconOff    = New-TrayIcon ([System.Drawing.Color]::FromArgb(214, 0, 110))
$IconPaused = New-TrayIcon ([System.Drawing.Color]::FromArgb(140, 140, 140))

$menu       = New-Object System.Windows.Forms.ContextMenuStrip
$statusItem = $menu.Items.Add('Starting...')
$statusItem.Enabled = $false
$menu.Items.Add('-') | Out-Null
$openItem   = $menu.Items.Add('Open Print station page')
$checkItem  = $menu.Items.Add('Check now')
$pauseItem  = $menu.Items.Add('Pause')
$logItem    = $menu.Items.Add('Open log')
$menu.Items.Add('-') | Out-Null
$quitItem   = $menu.Items.Add('Quit')

$script:Notify = New-Object System.Windows.Forms.NotifyIcon
$script:Notify.Icon = $IconOff
$script:Notify.Text = 'YeffoPrint Station'
$script:Notify.ContextMenuStrip = $menu
$script:Notify.Visible = $true

function Update-Tray {
    if ($script:Paused) {
        $text = 'Paused'
        $script:Notify.Icon = $IconPaused
    } elseif ($script:Online) {
        $bits = @()
        if ($script:Setup.label_printer -and $script:Setup.print_labels) { $bits += 'labels' }
        $bits += 'VersaWorks'
        if ($script:Setup.print_slips) { $bits += 'packing slips' }
        $text = 'On: ' + ($bits -join ', ')
        $script:Notify.Icon = $IconOn
    } else {
        $text = 'Can''t reach the site'
        $script:Notify.Icon = $IconOff
    }
    $statusItem.Text = $text
    $tip = "YeffoPrint Station - $text"
    $script:Notify.Text = $tip.Substring(0, [Math]::Min(63, $tip.Length))
}

$script:Busy = $false
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 5000

function Invoke-Tick {
    if ($script:Busy) { return }
    $script:Busy = $true
    try {
        if (((Get-Date) - $script:LastUpdate).TotalMinutes -ge 60) {
            $script:LastUpdate = Get-Date
            if (Test-ForUpdate) {
                $timer.Stop()
                $script:Notify.Visible = $false
                $mutex.ReleaseMutex()
                Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', "`"$ScriptPath`"") -WindowStyle Hidden
                [System.Windows.Forms.Application]::Exit()
                return
            }
        }
        Invoke-Check
        Update-Tray
    } catch {
        Write-Log "Check failed: $($_.Exception.Message)" 'ERROR'
    } finally {
        $script:Busy = $false
    }
}

$timer.Add_Tick({ Invoke-Tick })
$openItem.Add_Click({ Start-Process "$SiteUrl/wp-admin/admin.php?page=yeffoprint-next#/print-station" })
$checkItem.Add_Click({ Invoke-Tick })
$pauseItem.Add_Click({
    $script:Paused = -not $script:Paused
    $pauseItem.Text = $(if ($script:Paused) { 'Resume' } else { 'Pause' })
    Write-Log $(if ($script:Paused) { 'Paused.' } else { 'Resumed.' })
    Update-Tray
})
$logItem.Add_Click({ if (Test-Path $LogPath) { Start-Process notepad.exe $LogPath } })
$quitItem.Add_Click({
    $timer.Stop()
    $script:Notify.Visible = $false
    Write-Log 'Quit from the tray.'
    [System.Windows.Forms.Application]::Exit()
})
$script:Notify.Add_DoubleClick({ Start-Process "$SiteUrl/wp-admin/admin.php?page=yeffoprint-next#/print-station" })

Write-Log "YeffoPrint Station $StationVersion starting on $env:COMPUTERNAME."
Stop-OldSlipScript
try { Send-Report } catch { Write-Log "First report failed: $($_.Exception.Message)" 'WARN' }
Invoke-Tick
$timer.Start()
[System.Windows.Forms.Application]::Run()

$script:Notify.Dispose()
try { $mutex.ReleaseMutex() } catch {}
