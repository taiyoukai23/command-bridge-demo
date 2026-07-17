$ErrorActionPreference = "Stop"

$root = Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..")
$patterns = @(
  "C:\\Users\\John",
  "C:/Users/John",
  "C:\\Atlas-Clean",
  "C:/Atlas-Clean",
  "hermes-pack",
  "taiyoukai",
  "@gmail",
  "Tailscale",
  "192\.168\.",
  "10\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}",
  "api[_-]?key",
  "secret",
  "password",
  "private[_-]?key"
)

$excludeDirs = @(
  "\.git",
  "\node_modules",
  "\src-tauri\target",
  "\dist"
)

$files = Get-ChildItem -LiteralPath $root -Recurse -File -Force |
  Where-Object {
    $path = $_.FullName
    $isExcludedDir = $excludeDirs | Where-Object { $path -like "*$_*" }
    -not $isExcludedDir -and $path -ne $PSCommandPath
  }

$hits = foreach ($file in $files) {
  Select-String -LiteralPath $file.FullName -Pattern $patterns -CaseSensitive:$false -ErrorAction SilentlyContinue |
    ForEach-Object {
      [PSCustomObject]@{
        Path = $_.Path.Substring($root.Path.Length + 1)
        Line = $_.LineNumber
        Text = $_.Line.Trim()
      }
    }
}

if ($hits) {
  $hits | Format-Table -AutoSize | Out-String | Write-Host
  throw "Sanitize audit failed."
}

Write-Host "Sanitize audit passed."
