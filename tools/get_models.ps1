# Re-download the local OCR / ASR assets used by web/js/recog.js.
# All files are public, no keys, nothing is uploaded at runtime.
# Usage: powershell -ExecutionPolicy Bypass -File tools\get_models.ps1
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$ocr  = Join-Path $root 'web\vendor\ocr'
$asr  = Join-Path $root 'web\vendor\asr'
$tmp  = Join-Path $root '.cache\vosk'
New-Item -ItemType Directory -Force -Path $ocr, $asr, $tmp | Out-Null

function Get-File($url, $dest) {
    if (Test-Path $dest) {
        $have = (Get-Item $dest).Length
        Write-Host ("skip  {0} ({1:N0} B)" -f (Split-Path -Leaf $dest), $have)
        return
    }
    Write-Host ("get   {0}" -f $url)
    Invoke-WebRequest -Uri $url -OutFile $dest -UseBasicParsing
}

# --- OCR: tesseract.js 5.1.1 + core + chi_sim/eng (best_int), ~21 MB ---
$ocrFiles = @(
    @{ u = 'https://unpkg.com/tesseract.js@5.1.1/dist/tesseract.min.js';                       f = 'tesseract.min.js' },
    @{ u = 'https://unpkg.com/tesseract.js@5.1.1/dist/worker.min.js';                          f = 'worker.min.js' },
    @{ u = 'https://unpkg.com/tesseract.js-core@5.1.0/tesseract-core-simd-lstm.wasm.js';      f = 'tesseract-core-simd-lstm.wasm.js' },
    @{ u = 'https://unpkg.com/tesseract.js-core@5.1.0/tesseract-core-simd-lstm.wasm';         f = 'tesseract-core-simd-lstm.wasm' },
    @{ u = 'https://unpkg.com/tesseract.js-core@5.1.0/tesseract-core-lstm.wasm.js';           f = 'tesseract-core-lstm.wasm.js' },
    @{ u = 'https://unpkg.com/tesseract.js-core@5.1.0/tesseract-core-lstm.wasm';              f = 'tesseract-core-lstm.wasm' },
    @{ u = 'https://unpkg.com/@tesseract.js-data/chi_sim@1.0.0/4.0.0_best_int/chi_sim.traineddata.gz'; f = 'chi_sim.traineddata.gz' },
    @{ u = 'https://unpkg.com/@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz';       f = 'eng.traineddata.gz' }
)
foreach ($x in $ocrFiles) { Get-File $x.u (Join-Path $ocr $x.f) }

# --- ASR: vosk-browser 0.0.8 + Vosk small-cn 0.22 (~42 MB) ---
Get-File 'https://unpkg.com/vosk-browser@0.0.8/dist/vosk.js' (Join-Path $asr 'vosk.js')

$model = Join-Path $asr 'model.tar.gz'
if (-not (Test-Path $model)) {
    $zip = Join-Path $tmp 'small-cn.zip'
    # alphacephei.com is ~6 KB/s; the hf-mirror copy is ~50 s.
    if (-not (Test-Path $zip)) {
        Write-Host 'get   Vosk small-cn model (hf-mirror) ...'
        Invoke-WebRequest -Uri 'https://hf-mirror.com/xushunbin/vosk-model-cn-kaldi-multicn-0.15/resolve/main/vosk-model-small-cn-0.22.zip' -OutFile $zip -UseBasicParsing
    }
    Expand-Archive -Path $zip -DestinationPath $tmp -Force
    $dir = Join-Path $tmp 'vosk-model-small-cn-0.22'
    if (-not (Test-Path (Join-Path $dir 'am\final.mdl'))) { throw "model dir missing: $dir" }
    # vosk-browser expects the tar root folder to be named exactly 'model'.
    if (-not (Test-Path (Join-Path $tmp 'model'))) { Rename-Item -Path $dir -NewName 'model' }
    & tar.exe -czf $model -C $tmp model
}
Write-Host ''
Get-ChildItem $ocr, $asr | Select-Object Name, Length | Format-Table -AutoSize
Write-Host 'done. run: node tools/web_check_rec.mjs'
