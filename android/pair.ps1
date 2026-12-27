# Telefonu kablosuz ADB ile eslestirir: portu kendi bulur, yalnizca 6 haneli kodu sorar.
param([string]$Sdk = $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { "$env:USERPROFILE\android-sdk" }))
$adb = Join-Path $Sdk 'platform-tools\adb.exe'
Write-Host 'Telefonda: Kablosuz hata ayiklama > Cihazi esleme koduyla esle. O pencere acik kalsin.'
Write-Host 'Telefon bekleniyor...'
for ($i = 0; $i -lt 150; $i++) {
  $m = (& $adb mdns services | Select-String '_adb-tls-pairing\S*\s+(\S+:\d+)' | Select-Object -First 1)
  if ($m) {
    $addr = $m.Matches[0].Groups[1].Value
    Write-Host "Bulundu: $addr"
    & $adb pair $addr
    exit $LASTEXITCODE
  }
  Start-Sleep 2
}
Write-Host 'Eslestirme penceresi bulunamadi.'
exit 1
