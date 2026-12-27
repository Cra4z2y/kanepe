# Fare ve medya tuslari icin yardimci surec. Komutlari stdin'den satir satir okur:
#   m dx dy | d l/r | u l/r | w delta | k vk
Add-Type -Namespace Kanepe -Name Native -MemberDefinition @'
[DllImport("user32.dll")] public static extern void mouse_event(uint f, int x, int y, int d, IntPtr e);
[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint f, IntPtr e);
'@
$z = [IntPtr]::Zero
[Console]::Out.WriteLine('ready')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $p = $line.Split(' ')
  switch ($p[0]) {
    'm' { [Kanepe.Native]::mouse_event(0x0001, [int]$p[1], [int]$p[2], 0, $z) }
    'd' { [Kanepe.Native]::mouse_event($(if ($p[1] -eq 'r') { 0x0008 } else { 0x0002 }), 0, 0, 0, $z) }
    'u' { [Kanepe.Native]::mouse_event($(if ($p[1] -eq 'r') { 0x0010 } else { 0x0004 }), 0, 0, 0, $z) }
    'w' { [Kanepe.Native]::mouse_event(0x0800, 0, 0, [int]$p[1], $z) }
    'k' {
      [Kanepe.Native]::keybd_event([byte]$p[1], 0, 1, $z)
      [Kanepe.Native]::keybd_event([byte]$p[1], 0, 3, $z)
    }
  }
}
