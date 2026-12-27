# Gradle olmadan APK derler. Gerekenler: JDK 17+, Android SDK (platforms;android-35, build-tools;35.0.0).
# Kullanim: .\build.ps1 [-Install] [-Release]
# -Release kalici anahtarla imzalar (%USERPROFILE%\kanepe-imza, ilk seferde uretilir). O klasoru YEDEKLE, paylasma.
param([switch]$Install, [switch]$Release, [string]$Sdk = $env:ANDROID_HOME)
$ErrorActionPreference = 'Stop'
if (-not $Sdk) { throw 'ANDROID_HOME ayarli degil, -Sdk ile SDK yolunu ver.' }
$bt = Join-Path $Sdk 'build-tools\35.0.0'
$jar = Join-Path $Sdk 'platforms\android-35\android.jar'
$out = Join-Path $PSScriptRoot 'build'
if ($Release) {
  $dir = Join-Path $env:USERPROFILE 'kanepe-imza'
  $key = "$dir\kanepe.keystore"; $pass = "$dir\sifre.txt"; $alias = 'kanepe'; $dn = 'CN=Kanepe'
} else {
  $key = Join-Path $env:USERPROFILE '.android\debug.keystore'; $pass = $null; $alias = 'androiddebugkey'; $dn = 'CN=Android Debug'
}
function Invoke-Tool { & $args[0] @($args[1..($args.Count - 1)]); if ($LASTEXITCODE) { throw "$($args[0]) hata verdi" } }

if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force "$out\classes", (Split-Path $key) | Out-Null

Invoke-Tool "$bt\aapt2.exe" compile --dir "$PSScriptRoot\res" -o "$out\res.zip"
Invoke-Tool "$bt\aapt2.exe" link -I $jar --manifest "$PSScriptRoot\AndroidManifest.xml" -o "$out\base.apk" "$out\res.zip"
$src = @(Get-ChildItem -Recurse "$PSScriptRoot\src" -Filter *.java | ForEach-Object FullName)
Invoke-Tool javac -encoding UTF-8 --release 17 -nowarn -classpath $jar -d "$out\classes" @src
$classes = @(Get-ChildItem -Recurse "$out\classes" -Filter *.class | ForEach-Object FullName)
Invoke-Tool java -cp "$bt\lib\d8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib $jar --output $out @classes
Push-Location $out
try { Invoke-Tool "$bt\aapt.exe" add base.apk classes.dex | Out-Null } finally { Pop-Location }
Invoke-Tool "$bt\zipalign.exe" -f 4 "$out\base.apk" "$out\aligned.apk"
if (-not (Test-Path $key)) {
  # keytool her zaman PATH'te olmaz, java'nin kendi klasorunden bulunur
  $jhome = (cmd /c "java -XshowSettings:properties -version 2>&1" | Select-String 'java\.home = (.+)$').Matches[0].Groups[1].Value.Trim()
  if ($Release) {
    $b = New-Object byte[] 24; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
    [IO.File]::WriteAllText($pass, [BitConverter]::ToString($b).Replace('-', ''))
    $kp = @('-storepass:file', $pass, '-keypass:file', $pass)
  } else { $kp = @('-storepass', 'android', '-keypass', 'android') }
  & "$jhome\bin\keytool.exe" -genkeypair -keystore $key @kp -alias $alias -dname $dn -keyalg RSA -keysize 3072 -validity 10000
  if ($LASTEXITCODE) { throw 'Anahtar uretilemedi' }
}
$ksPass = if ($Release) { "file:$pass" } else { 'pass:android' }
Invoke-Tool java -jar "$bt\lib\apksigner.jar" sign --ks $key --ks-pass $ksPass --out "$out\kanepe.apk" "$out\aligned.apk"
Write-Host "Hazir: $out\kanepe.apk"
if ($Install) { Invoke-Tool "$Sdk\platform-tools\adb.exe" install -r "$out\kanepe.apk" }
