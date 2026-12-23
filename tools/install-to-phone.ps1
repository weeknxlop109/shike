# install-to-phone.ps1 -- 把 app-debug.apk 装到已连线的手机
# 用法（在你自己的 PowerShell 里跑，不要在受限环境里跑）：
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\install-to-phone.ps1
# 可选：-Apk <路径>  -NoLaunch

param(
    [string]$Apk,
    [switch]$NoLaunch
)

$ErrorActionPreference = 'Continue'
$ExpectedSize = 10427384
$ExpectedSha  = 'E8B148C6193C0883DB554F909A342302FCCA07F81A7924AE1448D64E8D6F5BDF'

function Find-Adb {
    $candidates = @(
        (Join-Path $PSScriptRoot '..\.toolchain\android-sdk\platform-tools\adb.exe'),
        (Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe')
    )
    foreach ($c in $candidates) { if (Test-Path $c) { return (Resolve-Path $c).Path } }
    $cmd = Get-Command adb.exe -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    return $null
}

function Invoke-Adb {
    param([string[]]$Arguments)
    $out = & $script:Adb @Arguments 2>&1
    $code = $LASTEXITCODE
    return [pscustomobject]@{ Output = ($out | Out-String).Trim(); ExitCode = $code }
}

if (-not $Apk) { $Apk = Join-Path $PSScriptRoot '..\shike-android\app\build\outputs\apk\debug\app-debug.apk' }
$item = Get-Item -LiteralPath $Apk -ErrorAction SilentlyContinue
if (-not $item) { Write-Host "APK not found: $Apk`nBuild it first: tools\build.ps1 :app:assembleDebug" -ForegroundColor Red; exit 2 }
$Apk = $item.FullName

$Adb = Find-Adb
if (-not $Adb) { Write-Host "adb.exe not found." -ForegroundColor Red; exit 2 }
Write-Host "adb : $Adb"

# --- 1. 先确认这份 APK 没被传坏 ---
$len = (Get-Item -LiteralPath $Apk).Length
$sha = (Get-FileHash -LiteralPath $Apk -Algorithm SHA256).Hash
Write-Host ("apk : {0}  {1:N0} bytes" -f $Apk, $len)
if ($len -ne $ExpectedSize -or $sha -ne $ExpectedSha) {
    Write-Host "WARN: size/hash differs from the verified build:" -ForegroundColor Yellow
    Write-Host "      expected $ExpectedSize bytes / $ExpectedSha"
    Write-Host "      actual   $len bytes / $sha"
}

# --- 2. 启动 adb 服务并等设备 ---
Write-Host "`n[1/4] starting adb server ..."
Invoke-Adb @('start-server') | Out-Null

$deadline = (Get-Date).AddSeconds(45)
while ((Get-Date) -lt $deadline) {
    $d = (Invoke-Adb @('devices')).Output
    $rows = @(($d -split "`r?`n") | Where-Object { $_ -match '^\S+\s+(device|unauthorized|offline)\s*$' })
    if ($rows.Count -gt 0) { break }
    Start-Sleep -Milliseconds 800
}

$d = (Invoke-Adb @('devices','-l')).Output
Write-Host $d

$rows = @(($d -split "`r?`n") | Where-Object { $_ -match '^\S+\s+(device|unauthorized|offline)\s' })
if ($rows.Count -eq 0) {
    Write-Host "[FAIL] no device. Check: cable / USB mode = file transfer / USB debugging on / driver." -ForegroundColor Red
    exit 3
}
if ($rows | Where-Object { $_ -match 'unauthorized' }) {
    Write-Host "[FAIL] phone shows 'USB debugging authorization'. Tap ALLOW on the phone, then run again." -ForegroundColor Red
    exit 3
}
if ($rows.Count -gt 1) {
    Write-Host "[FAIL] more than one device. Disconnect the others or set ANDROID_SERIAL." -ForegroundColor Red
    exit 3
}

$model = (Invoke-Adb @('shell','getprop','ro.product.model')).Output
$sdk   = (Invoke-Adb @('shell','getprop','ro.build.version.sdk')).Output
Write-Host "phone: $model (API $sdk)"

# --- 3. 安装 ---
Write-Host "`n[2/4] installing (adb install -r -d) ..."
$inst = Invoke-Adb @('install','-r','-d',$Apk)
Write-Host $inst.Output

if ($inst.Output -match 'INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match') {
    Write-Host "`n[3/4] signature conflict with the installed copy. Uninstalling old one ..." -ForegroundColor Yellow
    Write-Host "      (this clears app data: filesDir/shike)" -ForegroundColor Yellow
    Write-Host (Invoke-Adb @('uninstall','com.shike.app')).Output
    Write-Host "      retrying install ..."
    $inst = Invoke-Adb @('install','-d',$Apk)
    Write-Host $inst.Output
}

$paths = (Invoke-Adb @('shell','pm','path','com.shike.app')).Output
if ($paths -notmatch 'package:') {
    Write-Host "`n[FAIL] install did not land. Full adb output above." -ForegroundColor Red
    exit 4
}
Write-Host "installed: $paths"

# --- 4. 启动 ---
if (-not $NoLaunch) {
    Write-Host "`n[4/4] launching ..."
    Write-Host (Invoke-Adb @('shell','am','start','-W','-n','com.shike.app/.MainActivity')).Output
    Start-Sleep -Seconds 3
    $top = (Invoke-Adb @('shell','dumpsys','activity','activities')).Output
    $line = @(($top -split "`r?`n") | Where-Object { $_ -match 'mResumedActivity|mFocusedApp' }) -join "`n"
    if ($line) { Write-Host $line } else { Write-Host "(could not read the resumed activity)" }

    Write-Host "`n--- crash log (if any) ---"
    $crash = (Invoke-Adb @('logcat','-d','-t','400','AndroidRuntime:E','*:S')).Output
    if ($crash -match 'FATAL EXCEPTION') { Write-Host $crash -ForegroundColor Red }
    else { Write-Host "no FATAL EXCEPTION in the last 400 lines" -ForegroundColor Green }
}

Write-Host "`nDone." -ForegroundColor Green
