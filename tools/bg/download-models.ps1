$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

function Download-Asset {
  param(
    [string]$Url,
    [string]$RelPath
  )
  $Dest = Join-Path $Root $RelPath
  $Dir = Split-Path -Parent $Dest
  if (-not (Test-Path $Dir)) {
    New-Item -ItemType Directory -Path $Dir -Force | Out-Null
  }
  if ((Test-Path $Dest) -and ((Get-Item $Dest).Length -gt 0)) {
    $SizeMB = [math]::Round((Get-Item $Dest).Length / 1MB, 2)
    Write-Host "[SKIP] $RelPath ($SizeMB MB already cached)" -ForegroundColor DarkGray
    return
  }
  Write-Host "[GET ] $RelPath ..." -ForegroundColor Cyan
  & curl.exe -fL --retry 3 --retry-delay 2 --silent --show-error -o $Dest $Url
  if ($LASTEXITCODE -ne 0) {
    if (Test-Path $Dest) { Remove-Item $Dest -Force }
    throw "Failed to download $Url"
  }
  $SizeMB = [math]::Round((Get-Item $Dest).Length / 1MB, 2)
  Write-Host "[DONE] $RelPath ($SizeMB MB)" -ForegroundColor Green
}

Write-Host "Downloading SWFM BG Remover local AI cache..." -ForegroundColor White

# 1. BEN2-ONNX (Ultra SOTA 2025 Confidence-Guided Matting - fp16 ~209 MB)
Download-Asset "https://huggingface.co/onnx-community/BEN2-ONNX/resolve/main/config.json" "models\onnx-community\BEN2-ONNX\config.json"
Download-Asset "https://huggingface.co/onnx-community/BEN2-ONNX/resolve/main/preprocessor_config.json" "models\onnx-community\BEN2-ONNX\preprocessor_config.json"
Download-Asset "https://huggingface.co/onnx-community/BEN2-ONNX/resolve/main/onnx/model_fp16.onnx" "models\onnx-community\BEN2-ONNX\onnx\model_fp16.onnx"

# 2. BRIA RMBG-1.4 (Studio HD - quantized ~42 MB)
Download-Asset "https://huggingface.co/briaai/RMBG-1.4/resolve/main/config.json" "models\briaai\RMBG-1.4\config.json"
Download-Asset "https://huggingface.co/briaai/RMBG-1.4/resolve/main/preprocessor_config.json" "models\briaai\RMBG-1.4\preprocessor_config.json"
Download-Asset "https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model_quantized.onnx" "models\briaai\RMBG-1.4\onnx\model_quantized.onnx"

# 2. Xenova MODNet (Fast Lite - quantized ~6.3 MB + fp32 ~24.7 MB)
Download-Asset "https://huggingface.co/Xenova/modnet/resolve/main/config.json" "models\Xenova\modnet\config.json"
Download-Asset "https://huggingface.co/Xenova/modnet/resolve/main/preprocessor_config.json" "models\Xenova\modnet\preprocessor_config.json"
Download-Asset "https://huggingface.co/Xenova/modnet/resolve/main/onnx/model_quantized.onnx" "models\Xenova\modnet\onnx\model_quantized.onnx"

# 3. Transformers.js + ONNX Runtime WASM/WebGPU (JSEP) binaries (local offline runtime)
Download-Asset "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/transformers.min.js" "vendor\transformers\transformers.min.js"
Download-Asset "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/ort-wasm-simd-threaded.jsep.mjs" "vendor\transformers\ort-wasm-simd-threaded.jsep.mjs"
Download-Asset "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/ort-wasm-simd-threaded.jsep.wasm" "vendor\transformers\ort-wasm-simd-threaded.jsep.wasm"

Write-Host ""
Write-Host "All local AI models and runtime files cached successfully!" -ForegroundColor Green
