# 拾课 · 一键启动（双击 tools\serve.cmd，或右键「使用 PowerShell 运行」）
# 起「问答服务」（凭据只留在它那一侧）并在**新的浏览器窗口**里打开 http://127.0.0.1:8791/
# 想固定成「只用本地材料」的演示态：地址后面加 ?nolive=1
# 拾课固定使用 8791；8787 留给别的项目。8791 被占时先关掉占用者，不要混到别的端口。

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$port = 8791
$url = "http://127.0.0.1:$port/"
Push-Location $root
try {
  function Get-PageTitle {
    try {
      $r = Invoke-WebRequest $url -TimeoutSec 2 -UseBasicParsing
      if ($r.Content -match '<title>([^<]*)</title>') { return $Matches[1] }
      return ''
    } catch { return '' }
  }

  $ours = $false
  try {
    $h = Invoke-WebRequest ($url + 'api/health') -TimeoutSec 2 -UseBasicParsing
    $j = $h.Content | ConvertFrom-Json
    $ours = [bool]($j.ok -and ($j.name -eq 'shike'))
  } catch { }

  if ($ours) {
    Write-Host ('[拾课] 服务已在运行：' + $url) -ForegroundColor Green
  } else {
    $title = Get-PageTitle
    if ($title -and ($title -notmatch '拾课')) {
      Write-Host ('[拾课] 端口 ' + $port + ' 被别的项目占了（这个端口的首页标题是：' + $title + '）。') -ForegroundColor Red
      Write-Host ('[拾课] 先关掉占用 ' + $port + ' 的程序；拾课固定用 8791，不要打开别的端口找拾课。') -ForegroundColor Yellow
      return
    }

    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
      throw '需要 Node.js（20 或更高）。装好后再跑一次。'
    }
    # 启动正式服务时强制传入固定端口；测试脚本仍可通过自己的环境覆盖端口。
    $previousShikePort = $env:SHIKE_PORT
    try {
      $env:SHIKE_PORT = [string]$port
      Start-Process -FilePath node -ArgumentList 'tools/qa_service.mjs' -WindowStyle Hidden
    } finally {
      if ($null -eq $previousShikePort) {
        Remove-Item Env:SHIKE_PORT -ErrorAction SilentlyContinue
      } else {
        $env:SHIKE_PORT = $previousShikePort
      }
    }
    for ($i = 0; $i -lt 40; $i++) {
      Start-Sleep -Milliseconds 300
      try {
        $r = Invoke-WebRequest ($url + 'api/health') -TimeoutSec 1 -UseBasicParsing
        $j = $r.Content | ConvertFrom-Json
        Write-Host '[拾课] 问答服务已启动。' -ForegroundColor Green
        if (-not $j.ready) {
          Write-Host '[拾课] 还没配凭据：页面会用这一讲的材料直接作答。' -ForegroundColor Yellow
        }
        break
      } catch { }
    }
  }

  $nowTitle = Get-PageTitle
  if ($nowTitle -notmatch '拾课') {
    Write-Host ('[拾课] 警告：' + $url + ' 现在返回的首页是「' + $nowTitle + '」，不是拾课。看端口是否被占，再 Ctrl+Shift+R 硬刷新。') -ForegroundColor Red
  }

  # 关键：开一个**全新窗口**，不复用浏览器里已经开着的标签（否则切不到前台，容易看成别的项目）
  $browsers = @(
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  )
  $exe = $browsers | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($exe) {
    Write-Host ('[拾课] 用新窗口打开：' + $url) -ForegroundColor Cyan
    Start-Process -FilePath $exe -ArgumentList '--new-window', $url
  } else {
    Write-Host ('[拾课] 用默认浏览器打开：' + $url) -ForegroundColor Cyan
    Start-Process $url
  }

  Write-Host '[拾课] 标题应该是「拾课 · 现场听，回来对」。看到别的项目先看地址栏端口，再 Ctrl+Shift+R。' -ForegroundColor DarkGray
} finally {
  Pop-Location
}
