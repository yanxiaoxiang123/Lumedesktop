param(
    [string]$BuildDirectory = "$PSScriptRoot/../../../build-artifacts/native-rebuild/debug",
    [string]$OutputDirectory = "$PSScriptRoot/../../../build-artifacts/music-desktop-controls"
)
$ErrorActionPreference = 'Stop'
$build = [IO.Path]::GetFullPath($BuildDirectory)
$target = 'lume-music-desktop_controls-test'
& cmake --build $build --target $target
if ($LASTEXITCODE) { throw "Widget test build failed ($LASTEXITCODE)" }
$exe = Join-Path $build "tests/unit/$target.exe"
& $exe ([IO.Path]::GetFullPath($OutputDirectory))
if ($LASTEXITCODE) { throw "Widget test failed ($LASTEXITCODE)" }
