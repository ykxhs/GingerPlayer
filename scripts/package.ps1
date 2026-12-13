#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$projectRoot = Split-Path -Parent $PSScriptRoot
$downloads = Join-Path $projectRoot 'downloads'
$artifacts = Join-Path $projectRoot 'artifacts'
$buildId = [guid]::NewGuid().ToString('N')
$temporaryZip = Join-Path $downloads "GingerPlayer-$buildId.tmp"
$releaseZip = Join-Path $downloads 'GingerPlayer.zip'
$verificationDir = Join-Path $artifacts "verify-$buildId"

# Keep the release independent of working files, local configuration and server secrets.
$files = @(
    'manifest.json'
    'popup.html'
    'offscreen.html'
    'assets/icons/icon-16.png'
    'assets/icons/icon-32.png'
    'assets/icons/icon-48.png'
    'assets/icons/icon-128.png'
    'assets/playlist-art.png'
    'rules/bilibili-media.json'
    'src/background.js'
    'src/icons.js'
    'src/offscreen.js'
    'src/popup.css'
    'src/popup.js'
    'src/core/bilibili-audio.js'
    'src/core/bilibili-search.js'
    'src/core/catalog.js'
    'src/core/discovery.js'
    'src/core/library-search.js'
    'src/core/player-state.js'
    'src/core/storage.js'
    'src/data/catalog.json'
)

[void][System.IO.Directory]::CreateDirectory($downloads)
[void][System.IO.Directory]::CreateDirectory($artifacts)
$timestamp = [DateTimeOffset]::new(2000, 1, 1, 0, 0, 0, [TimeSpan]::Zero)
try {
    $archive = [System.IO.Compression.ZipFile]::Open($temporaryZip, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($path in $files) {
            $source = Join-Path $projectRoot $path
            $bytes = [System.IO.File]::ReadAllBytes($source)
            $entry = $archive.CreateEntry($path, [System.IO.Compression.CompressionLevel]::Optimal)
            $entry.LastWriteTime = $timestamp
            $entry.ExternalAttributes = 0
            $stream = $entry.Open()
            try {
                $stream.Write($bytes, 0, $bytes.Length)
            } finally {
                $stream.Dispose()
            }
        }
    } finally {
        $archive.Dispose()
    }

    [System.IO.Compression.ZipFile]::ExtractToDirectory($temporaryZip, $verificationDir)
    $manifestPath = Join-Path $verificationDir 'manifest.json'
    $manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($manifest.manifest_version -ne 3 -or $manifest.name -cne 'GingerPlayer' -or
        $manifest.action.default_popup -cne 'popup.html' -or $manifest.background.service_worker -cne 'src/background.js') {
        throw 'The packaged extension manifest is invalid.'
    }
    $references = @(
        $manifest.icons.PSObject.Properties.Value
        $manifest.action.default_icon.PSObject.Properties.Value
        $manifest.declarative_net_request.rule_resources.path
    )
    foreach ($reference in $references) {
        if ($files -cnotcontains $reference) { throw "Missing manifest resource: $reference" }
    }
    foreach ($path in $files) {
        $sourceHash = Get-FileHash -LiteralPath (Join-Path $projectRoot $path) -Algorithm SHA256
        $extractedHash = Get-FileHash -LiteralPath (Join-Path $verificationDir $path) -Algorithm SHA256
        if ($sourceHash.Hash -ne $extractedHash.Hash) { throw "Archive verification failed: $path" }
    }

    Move-Item -LiteralPath $temporaryZip -Destination $releaseZip -Force
    $hash = Get-FileHash -LiteralPath $releaseZip -Algorithm SHA256
    Write-Host "GingerPlayer $($manifest.version)  $releaseZip"
    Write-Host "SHA256  $($hash.Hash)"
    $env:GINGER_EXTENSION_DIR = $verificationDir
    Write-Output $verificationDir
} finally {
    if (Test-Path -LiteralPath $temporaryZip) { Remove-Item -LiteralPath $temporaryZip -Force }
}
