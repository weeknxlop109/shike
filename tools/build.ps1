# build.ps1 -- one-shot Android build wrapper for this machine.
# Usage: powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\build.ps1 [gradle args...]
#        e.g.  ... -File tools\build.ps1 :app:compileDebugKotlin
#              ... -File tools\build.ps1 :app:assembleDebug
#              ... -File tools\build.ps1 :app:testDebugUnitTest
#
# ASCII-only on purpose: a UTF-8 BOM-less .ps1 under PowerShell reads as ANSI and
# mangles Chinese literals. Everything machine-specific is derived, not typed.
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$GradleArgs)

$ErrorActionPreference = 'Stop'
$root      = Split-Path -Parent $PSScriptRoot          # repo root, keeps non-ASCII chars

# Windows + GBK code page: Java decodes argv with the ANSI code page, so any jar or
# class path containing Chinese gets mangled in *forked* JVMs and in native tools
# (aapt2, test workers) -> "ClassNotFoundException: GradleWorkerMain". A directory
# junction with an ASCII name keeps the sources where they are but gives every
# spawned process an ASCII view of the same tree.
$asciiLink = 'E:\dswork\shike'
if (Test-Path (Join-Path $asciiLink 'shike-android')) {
  $root = $asciiLink
  $toolchain = Join-Path $root '.toolchain'
}
$toolchain = Join-Path $root '.toolchain'
$sdk       = Join-Path $toolchain 'android-sdk'
$jdk       = Join-Path $toolchain 'jdk21'
$gradle    = Join-Path $toolchain 'gradle-8.13\bin\gradle.bat'

foreach ($p in @($jdk, $gradle, $sdk)) {
  if (-not (Test-Path $p)) { throw "missing toolchain piece: $p" }
}

$env:JAVA_HOME          = $jdk
$env:GRADLE_USER_HOME   = Join-Path $toolchain 'gradle-home'   # default C:\Users\*\.gradle breaks on this box
$env:ANDROID_USER_HOME  = Join-Path $toolchain 'android-home'  # default C:\Users\*\.android breaks on this box
$env:ANDROID_SDK_ROOT   = $sdk
$env:ANDROID_HOME       = $sdk

# The DSH sandbox denies writing to %LOCALAPPDATA%\Temp, which kills the Kotlin
# daemon with "kotlin-compiler-in-hie-*.alive: AccessDeniedException". The tmpdir
# must therefore stay *inside the session workspace* (.toolchain/tmp); anything
# above the workspace root (E:\dswork\tmp) is outside the sandbox and gets denied.
$tmp = Join-Path $toolchain 'tmp'
if (-not (Test-Path $tmp)) { New-Item -ItemType Directory -Force -Path $tmp | Out-Null }
$env:JAVA_TOOL_OPTIONS = "-Djava.io.tmpdir=$tmp"

if (-not $GradleArgs -or $GradleArgs.Count -eq 0) {
  $GradleArgs = @(':app:assembleDebug')
}

# --console=plain keeps the log readable and CI-friendly; --no-daemon avoids leaving
# a stray 3 GB daemon behind on a machine that also runs an IDE.
$all = @('--no-daemon', '--console=plain', '-p', (Join-Path $root 'shike-android')) + $GradleArgs
Write-Host "gradle $($all -join ' ')" -ForegroundColor DarkGray
& $gradle @all
exit $LASTEXITCODE
