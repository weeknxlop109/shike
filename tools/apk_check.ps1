# apk_check.ps1 -- is this .apk installable, and is this copy intact?
# Usage: powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\apk_check.ps1 <path-to.apk>
#
# Why it exists: the one failure mode a build cannot catch is the file *between*
# the build and the phone. WeChat/QQ transfers rename and sometimes truncate
# app-debug.apk, and the phone then says "解析软件包出现问题" for a package that
# is perfectly fine on disk. So: copy the file back off the phone, run this, and
# compare the SHA-256 / size with the reference build.
#
# ASCII-only on purpose: a BOM-less UTF-8 .ps1 read as ANSI mangles Chinese text.

param([Parameter(Mandatory = $true, Position = 0)][string]$Apk)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$toolchain = Join-Path $root '.toolchain'
$bt = Join-Path $toolchain 'android-sdk\build-tools\35.0.0'

if (-not (Test-Path $Apk)) { throw "no such file: $Apk" }
$Apk = (Resolve-Path $Apk).Path
$f = Get-Item $Apk

Write-Host "== file ==" -ForegroundColor Cyan
"{0}" -f $Apk
"size      : {0:N0} bytes ({1:N2} MB)" -f $f.Length, ($f.Length / 1MB)
"sha256    : {0}" -f (Get-FileHash $Apk -Algorithm SHA256).Hash
"modified  : {0}" -f $f.LastWriteTime

Write-Host "`n== zip integrity (a truncated transfer shows up here) ==" -ForegroundColor Cyan
Add-Type -AssemblyName System.IO.Compression.FileSystem
try {
  $zip = [System.IO.Compression.ZipFile]::OpenRead($Apk)
  $bad = 0
  foreach ($e in $zip.Entries) {
    if ($e.Length -gt 0) {
      try { $s = $e.Open(); $buf = New-Object byte[] 65536; while ($s.Read($buf, 0, $buf.Length) -gt 0) { }; $s.Dispose() }
      catch { $bad++; "  UNREADABLE: $($e.FullName)" }
    }
  }
  "entries   : {0}  unreadable: {1}" -f $zip.Entries.Count, $bad
  $hasDex = @($zip.Entries | Where-Object { $_.FullName -like 'classes*.dex' }).Count
  $hasManifest = [bool]($zip.Entries | Where-Object { $_.FullName -eq 'AndroidManifest.xml' })
  "dex files : {0}   manifest: {1}" -f $hasDex, $hasManifest
  $zip.Dispose()
  if ($bad -gt 0 -or -not $hasManifest) { Write-Host "  => this copy is damaged, rebuild/re-transfer it" -ForegroundColor Red }
} catch {
  Write-Host "  => zip cannot be opened at all: $($_.Exception.Message)" -ForegroundColor Red
}

if (-not (Test-Path $bt)) { Write-Host "`n(build-tools 35.0.0 not found, skipping signature/alignment checks)" -ForegroundColor Yellow; exit 0 }

# Native tools write progress/warnings to stderr; under ErrorActionPreference=Stop
# PowerShell 5 turns that into a terminating NativeCommandError. Let them talk.
$ErrorActionPreference = 'Continue'

# Two quirks on this box, both worked around below:
#  * zipalign writes nothing when its stdout is a file or a pipe -- only its exit
#    code is trustworthy, so alignment is judged by $LASTEXITCODE alone.
#  * apksigner is a .bat, so its output only survives when captured through the
#    PowerShell pipeline with 2>&1 (a `>` redirect loses the java warnings).

Write-Host "`n== signature ==" -ForegroundColor Cyan
$sig = (& (Join-Path $bt 'apksigner.bat') verify --verbose --print-certs $Apk 2>&1 | Out-String)
$sigOk = $LASTEXITCODE -eq 0
($sig -split "`r?`n" | Where-Object { $_ -match 'Verified using v\d|DOES NOT VERIFY|Signer #1 certificate SHA-256' }) |
  ForEach-Object { "  $($_.Trim())" }
if ($sigOk) { "  => OK" } else { Write-Host "  => signature INVALID: the phone will refuse this package" -ForegroundColor Red }

Write-Host "`n== zipalign (4-byte, required for targetSdk 30+) ==" -ForegroundColor Cyan
& (Join-Path $bt 'zipalign.exe') -c -p 4 $Apk | Out-Null
if ($LASTEXITCODE -eq 0) { "  OK" } else { Write-Host "  => FAILED: entries are not 4-byte aligned, re-run assembleDebug" -ForegroundColor Red }

Write-Host "`n== manifest ==" -ForegroundColor Cyan
$badging = (& (Join-Path $bt 'aapt2.exe') dump badging $Apk 2>&1 | Out-String)
($badging -split "`r?`n" | Where-Object { $_ -match '^package:|^sdkVersion|^minSdkVersion|^targetSdkVersion|^launchable-activity|^application-label:' }) |
  ForEach-Object { "  $($_.Trim())" }

Write-Host "`nReminder: Android 8.0 (API 26) or newer is required by minSdk 26." -ForegroundColor DarkGray
