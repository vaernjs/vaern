# Fails when a Windows binary imports the Visual C++ runtime DLLs, which
# .cargo/config.toml links statically. Usage: check-windows-crt.ps1 <exe>
param([Parameter(Mandatory = $true)][string]$Binary)
$ErrorActionPreference = "Stop"

$vswhere = Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio\Installer\vswhere.exe"
$vs = & $vswhere -latest -products * -property installationPath
$dumpbin = Get-ChildItem (Join-Path $vs "VC\Tools\MSVC\*\bin\Hostx64\x64\dumpbin.exe") |
    Select-Object -First 1
if (-not $dumpbin) {
    Write-Error "dumpbin.exe not found under $vs; install the MSVC build tools."
}

$imports = & $dumpbin.FullName /nologo /dependents $Binary |
    Where-Object { $_ -match '\.dll\s*$' } |
    ForEach-Object { $_.Trim() }
Write-Output "$Binary imports: $($imports -join ', ')"
$crt = $imports | Where-Object { $_ -match '^(vcruntime|msvcp|ucrtbase|api-ms-win-crt-)' }
if ($crt) {
    Write-Output "::error title=Dynamic C runtime::$Binary imports $($crt -join ', '); build with +crt-static (.cargo/config.toml)."
    exit 1
}
