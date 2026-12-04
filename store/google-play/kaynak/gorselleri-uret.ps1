param([string]$Root)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -Path (Join-Path $PSScriptRoot 'gorselleri-uret.cs') -ReferencedAssemblies System.Drawing
[ListingArt]::Run($Root)
