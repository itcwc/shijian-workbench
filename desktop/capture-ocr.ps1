# Windows PowerShell 5.1. Only the selected PNG is piped in. No image files or network requests.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$engineType = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$resultType = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType=WindowsRuntime]
$decoderType = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType=WindowsRuntime]
$bitmapType = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1

function Wait-OcrResult($operation, $resultClass) {
  $task = $asTask.MakeGenericMethod($resultClass).Invoke($null, @($operation))
  $task.GetAwaiter().GetResult()
}

$languages = $engineType::AvailableRecognizerLanguages
$chinese = $languages | Where-Object { $_.LanguageTag -like 'zh-*' } |
  Sort-Object { $_.LanguageTag -notlike 'zh-Hans*' } | Select-Object -First 1
$english = $languages | Where-Object { $_.LanguageTag -like 'en-*' } | Select-Object -First 1
if ($env:SHIJIAN_OCR_LANGUAGE -eq 'en') { $chinese = $null }
if ($env:SHIJIAN_OCR_LANGUAGE -eq 'zh-CN') { $english = $null }
if (-not $chinese -and -not $english) { exit 2 }

$inputImage = [System.IO.MemoryStream]::new()
try {
  [Console]::OpenStandardInput().CopyTo($inputImage)
  $inputImage.Position = 0
  $stream = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($inputImage)
  $decoder = Wait-OcrResult $decoderType::CreateAsync($stream) $decoderType
  $bitmap = Wait-OcrResult $decoder.GetSoftwareBitmapAsync(
    [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Ignore
  ) $bitmapType

  # The Chinese model recognizes mixed text. Use the English model for Latin-only regions.
  $text = ''
  foreach ($language in @($chinese, $english)) {
    if (-not $language) { continue }
    $engine = $engineType::TryCreateFromLanguage($language)
    if (-not $engine) { continue }
    $result = Wait-OcrResult $engine.RecognizeAsync($bitmap) $resultType
    $lines = $result.Lines | ForEach-Object { $_.Text }
    $recognized = ($lines -join [Environment]::NewLine).Trim()
    if ($recognized) { $text = $recognized }
    if ($text -match '[\u3400-\u9fff]') { break }
  }
  $outputBytes = [System.Text.Encoding]::UTF8.GetBytes($text)
  [Console]::OpenStandardOutput().Write($outputBytes, 0, $outputBytes.Length)
} finally {
  if ($bitmap) { $bitmap.Dispose() }
  if ($stream) { $stream.Dispose() }
  $inputImage.Dispose()
}
