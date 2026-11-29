# TCMB gosterge kurlarini (today.xml) cekip data/kurlar.json ve data/kur-gecmisi.json dosyalarina yazar.
# GitHub Actions'ta (pwsh) ve yerelde (Windows PowerShell 5.1) calisir. Dosya bilerek yalnizca ASCII karakter icerir.
# Kullanilan deger: doviz alis kuru (ForexBuying) - varlik degerlemesinde kullanilir; satis kuru da saklanir.
param([string]$OutDir = "data")
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$resp = Invoke-WebRequest -Uri "https://www.tcmb.gov.tr/kurlar/today.xml" -UseBasicParsing -TimeoutSec 60 -Headers @{ "User-Agent" = "Mozilla/5.0 (servet-kur-guncelleme)" }
[xml]$xml = $resp.Content

$root = $xml.Tarih_Date
$inv = [Globalization.CultureInfo]::InvariantCulture
$date = [datetime]::ParseExact($root.Date, "MM/dd/yyyy", $inv).ToString("yyyy-MM-dd")
function Get-Rate([string]$code) {
  $c = $root.Currency | Where-Object { $_.CurrencyCode -eq $code } | Select-Object -First 1
  if (-not $c) { throw "$code not found in TCMB response" }
  [ordered]@{ alis = [double]::Parse($c.ForexBuying, $inv); satis = [double]::Parse($c.ForexSelling, $inv) }
}
$usd = Get-Rate "USD"; $eur = Get-Rate "EUR"
if ($usd.alis -le 0 -or $eur.alis -le 0) { throw "Invalid rate" }

$dir = [IO.Path]::GetFullPath((Join-Path (Get-Location).Path $OutDir))
[IO.Directory]::CreateDirectory($dir) | Out-Null
$utf8 = New-Object Text.UTF8Encoding($false)
$current = [ordered]@{ kaynak = "TCMB"; tur = "doviz_alis"; tarih = $date; USD = $usd; EUR = $eur }
[IO.File]::WriteAllText([IO.Path]::Combine($dir, "kurlar.json"), ($current | ConvertTo-Json -Depth 4), $utf8)

# Gunluk gecmis: { "YYYY-MM-DD": { "USD": alis, "EUR": alis } }
$histPath = [IO.Path]::Combine($dir, "kur-gecmisi.json")
$hist = @{}
if ([IO.File]::Exists($histPath)) {
  $old = [IO.File]::ReadAllText($histPath, $utf8) | ConvertFrom-Json
  foreach ($p in $old.PSObject.Properties) { $hist[$p.Name] = [ordered]@{ USD = [double]$p.Value.USD; EUR = [double]$p.Value.EUR } }
}
$hist[$date] = [ordered]@{ USD = $usd.alis; EUR = $eur.alis }
$sorted = [ordered]@{}
foreach ($k in ($hist.Keys | Sort-Object)) { $sorted[$k] = $hist[$k] }
[IO.File]::WriteAllText($histPath, ($sorted | ConvertTo-Json -Depth 4), $utf8)

Write-Output "TCMB $date USD=$($usd.alis) EUR=$($eur.alis)"
