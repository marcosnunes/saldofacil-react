$ErrorActionPreference = 'Stop'

# Microsoft Partner Center identity values
$env:MS_STORE_IDENTITY_NAME = '9694MarcosNunes.SaldoFcilIA'
$env:MS_STORE_PUBLISHER = 'CN=73B8D02F-B8A7-4931-B83C-70AFB7116E85'
$env:MS_STORE_PUBLISHER_DISPLAY_NAME = 'Marcos Nunes'
# Keep the script ASCII-compatible with Windows PowerShell 5.1.
$env:MS_STORE_DISPLAY_NAME = 'Saldo F{0}cil IA' -f [char]0x00E1

Write-Host 'Generating Microsoft Store AppX package...' -ForegroundColor Cyan
npm run desktop:appx

if ($LASTEXITCODE -ne 0) {
  throw 'desktop:appx failed.'
}

Write-Host 'AppX generated successfully.' -ForegroundColor Green
Write-Host 'Output folder: release' -ForegroundColor Yellow
