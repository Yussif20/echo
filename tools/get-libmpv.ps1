# Downloads the pinned libmpv build into vendor\ (the DLL is 120 MB, too big for git).
#
#   powershell -ExecutionPolicy Bypass -File tools\get-libmpv.ps1
#
# To move to a newer mpv: change $Build and $Name, run with -NoCheck once, test Echo,
# then put the new DLL's SHA-256 in $Sha. Use the plain x86_64 build, not "-v3":
# v3 needs AVX2 and will not start on older PCs.
# (This file is ASCII on purpose: Windows PowerShell 5.1 misreads UTF-8 scripts.)

param([switch]$NoCheck)

$ErrorActionPreference = "Stop"
$Build = "20261210"
$Name  = "mpv-dev-x86_64-20261210-git-afd386480c.7z"
$Sha   = "0cdea144d82472c0fa7b74e6184d30cbea123d2bcad9f4f8dec9bded4fccb62a"
$Url   = "https://github.com/shinchiro/mpv-winbuild-cmake/releases/download/$Build/$Name"

$root   = Split-Path $PSScriptRoot -Parent
$vendor = Join-Path $root "vendor"
$tmp    = Join-Path $env:TEMP ("echo-libmpv-" + [guid]::NewGuid())
New-Item -ItemType Directory -Force $tmp, $vendor | Out-Null

try {
    Write-Host "Downloading $Name"
    Invoke-WebRequest $Url -OutFile (Join-Path $tmp "mpv.7z") -UseBasicParsing
    & "$env:SystemRoot\System32\tar.exe" -xf (Join-Path $tmp "mpv.7z") -C $tmp
    if ($LASTEXITCODE -ne 0) { throw "tar could not unpack the archive" }

    $dll = Join-Path $tmp "libmpv-2.dll"
    $got = (Get-FileHash $dll -Algorithm SHA256).Hash.ToLower()
    if (-not $NoCheck -and $got -ne $Sha) { throw "SHA-256 mismatch: $got" }

    Copy-Item $dll $vendor -Force
    Copy-Item (Join-Path $tmp "include") $vendor -Recurse -Force
    Write-Host "vendor\libmpv-2.dll ready ($got)"
}
finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
