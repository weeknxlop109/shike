# Bootstrap the local Android toolchain.
# ASCII-only on purpose: Windows PowerShell 5.1 reads .ps1 as ANSI unless it has a BOM,
# so a Chinese path literal inside this file would be decoded wrong. The workspace
# root is therefore derived from the script location instead of being hardcoded.
#
# Notes learned the hard way:
#  - $ErrorActionPreference must NOT be 'Stop' here: java/sdkmanager write normal output
#    to stderr, which PowerShell turns into NativeCommandError and would abort the run.
#  - Never use `<` redirection (unsupported in PowerShell); pipe answers instead.
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = Join-Path (Split-Path -Parent $PSScriptRoot) '.toolchain'
$sdk  = Join-Path $root 'android-sdk'
Write-Host "[root] $root"

function Expand-Zip($zip, $dest) {
    if (Test-Path $dest) { Write-Host "[skip] exists: $dest"; return $true }
    if (-not (Test-Path $zip)) { Write-Host "[fail] missing $zip"; return $false }
    Write-Host "[unzip] $zip"
    try { [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $dest); return $true }
    catch { Write-Host "[fail] unzip: $($_.Exception.Message)"; return $false }
}

# --- JDK 21 ---
$jdk = Join-Path $root 'jdk21'
if (-not (Test-Path (Join-Path $jdk 'bin\java.exe'))) {
    $tmpJdk = Join-Path $root '_jdk_tmp'
    if (Expand-Zip (Join-Path $root 'jdk21.zip') $tmpJdk) {
        $inner = Get-ChildItem $tmpJdk -Directory | Select-Object -First 1
        if ($inner) { Move-Item $inner.FullName $jdk }
        Remove-Item $tmpJdk -Recurse -Force -ErrorAction SilentlyContinue
    }
}
Write-Host "[jdk] java.exe present: $(Test-Path (Join-Path $jdk 'bin\java.exe'))"

# --- Gradle ---
$gradle = Join-Path $root 'gradle-8.13'
if (-not (Test-Path (Join-Path $gradle 'bin\gradle.bat'))) {
    $tmpGradle = Join-Path $root '_gradle_tmp'
    if (Expand-Zip (Join-Path $root 'gradle-8.13-bin.zip') $tmpGradle) {
        $innerG = Get-ChildItem $tmpGradle -Directory | Select-Object -First 1
        if ($innerG) { Move-Item $innerG.FullName $gradle }
        Remove-Item $tmpGradle -Recurse -Force -ErrorAction SilentlyContinue
    }
}
Write-Host "[gradle] gradle.bat present: $(Test-Path (Join-Path $gradle 'bin\gradle.bat'))"

# --- Android cmdline-tools ---
# sdkmanager expects $SDK/cmdline-tools/latest/bin/sdkmanager.bat
$latest = Join-Path (Join-Path $sdk 'cmdline-tools') 'latest'
if (-not (Test-Path (Join-Path $latest 'bin\sdkmanager.bat'))) {
    New-Item -ItemType Directory -Force -Path (Join-Path $sdk 'cmdline-tools') | Out-Null
    $tmpCmd = Join-Path $root '_cmd_tmp'
    if (Expand-Zip (Join-Path $root 'commandlinetools-win.zip') $tmpCmd) {
        if (Test-Path $latest) { Remove-Item $latest -Recurse -Force }
        Move-Item (Join-Path $tmpCmd 'cmdline-tools') $latest
        Remove-Item $tmpCmd -Recurse -Force -ErrorAction SilentlyContinue
    }
}
$sdkmanager = Join-Path $latest 'bin\sdkmanager.bat'
Write-Host "[sdk] sdkmanager present: $(Test-Path $sdkmanager)"

$env:JAVA_HOME = $jdk
$env:PATH = "$jdk\bin;" + $env:PATH
Write-Host "[env] JAVA_HOME=$env:JAVA_HOME"

if (-not (Test-Path (Join-Path $sdk 'platforms\android-35\android.jar'))) {
    $yesFile = Join-Path $root 'yes.txt'
    if (-not (Test-Path $yesFile)) {
        [System.IO.File]::WriteAllText($yesFile, ((1..80 | ForEach-Object { 'y' }) -join "`r`n"), [System.Text.Encoding]::ASCII)
    }
    Write-Host "[sdk] accepting licenses..."
    Get-Content $yesFile | & $sdkmanager "--sdk_root=$sdk" --licenses 2>&1 | Select-Object -Last 3

    $packages = @('platform-tools', 'platforms;android-35', 'build-tools;35.0.0')
    Write-Host "[sdk] installing: $($packages -join ', ')"
    & $sdkmanager "--sdk_root=$sdk" @packages 2>&1 | Select-Object -Last 12
}

Write-Host ""
Write-Host "=== result ==="
foreach ($d in @('platforms', 'build-tools', 'platform-tools')) {
    $p = Join-Path $sdk $d
    if (Test-Path $p) { Get-ChildItem $p -Directory -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "  $d/$($_.Name)" } }
}
Write-Host "android.jar: $(Test-Path (Join-Path $sdk 'platforms\android-35\android.jar'))"
Write-Host "aapt2: $(Test-Path (Join-Path $sdk 'build-tools\35.0.0\aapt2.exe'))"
Write-Host "adb: $(Test-Path (Join-Path $sdk 'platform-tools\adb.exe'))"
