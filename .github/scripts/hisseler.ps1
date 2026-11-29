# BIST hisse kapanis fiyatlarini (Yahoo Finance, gayriresmi) cekip data/hisse-fiyatlari.json dosyasina yazar.
# Gizlilik: kullanicinin hisseleri degil, genis bir BIST listesi cekilir (depo herkese acik).
# GitHub Actions'ta (pwsh) ve yerelde (Windows PowerShell 5.1) calisir. Dosya bilerek yalnizca ASCII icerir.
param([string]$OutDir = "data")
$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$codes = @"
AEFES AGHOL AGROT AHGAZ AKBNK AKSA AKSEN ALARK ALFAS ALTNY ANSGR ARCLK ASELS ASTOR AVPGY BERA BIMAS BINHO BJKAS BRSAN
BRYAT BSOKE BTCIM CANTE CCOLA CIMSA CLEBI CVKMD CWENE DOAS DOHOL DSTKF ECILC EFORC EGEEN EKGYO ENERY ENJSA ENKAI ENTRA
EREGL EUPWR FENER FROTO GARAN GESAN GLRMK GOLTS GRSEL GRTHO GSRAY GUBRF HALKB HEKTS ISCTR ISMEN IZENR KCAER KCHOL KONTR
KONYA KOZAA KOZAL KRDMD KTLEV KUYAS LIDER LMKDC MAGEN MAVI MGROS MIATK MPARK OBAMS ODAS OTKAR OYAKC PASEU PATEK PETKM
PGSUS QUAGR RALYH REEDR SAHOL SASA SELEC SISE SKBNK SMRTG SOKM TABGD TAVHL TCELL THYAO TKFEN TOASO TRENJ TRMET TSKB
TTKOM TTRAK TUKAS TUPRS TURSG ULKER VAKBN VESTL YEOTK YKBNK ZOREN AKFYE BANVT DEVA LOGO NETAS INDES KAREL ALBRK SNGYO
"@ -split "\s+" | Where-Object { $_ } | Sort-Object -Unique

$headers = @{ "User-Agent" = "servet-fiyat-guncelleme (kisisel kullanim)" }
$out = [ordered]@{}
$fail = 0
foreach ($c in $codes) {
  try {
    $j = Invoke-RestMethod -Uri "https://query1.finance.yahoo.com/v8/finance/chart/$c.IS?range=5d&interval=1d" -Headers $headers -TimeoutSec 30
    $m = $j.chart.result[0].meta
    if ($m -and $m.regularMarketPrice -gt 0 -and $m.currency -eq "TRY") {
      $date = [DateTimeOffset]::FromUnixTimeSeconds([long]$m.regularMarketTime).ToOffset([TimeSpan]::FromHours(3)).ToString("yyyy-MM-dd")
      $out[$c] = [ordered]@{ fiyat = [math]::Round([double]$m.regularMarketPrice, 4); tarih = $date }
    } else { $fail++ }
  } catch { $fail++ }
  Start-Sleep -Milliseconds 250
}
if ($out.Count -lt 20) { throw "Too few prices fetched ($($out.Count)); not overwriting." }

$last = ($out.Values | ForEach-Object { $_.tarih } | Sort-Object | Select-Object -Last 1)
$doc = [ordered]@{ kaynak = "Yahoo Finance (BIST, gayriresmi)"; tarih = $last; hisseler = $out }
$dir = [IO.Path]::GetFullPath((Join-Path (Get-Location).Path $OutDir))
[IO.Directory]::CreateDirectory($dir) | Out-Null
[IO.File]::WriteAllText([IO.Path]::Combine($dir, "hisse-fiyatlari.json"), ($doc | ConvertTo-Json -Depth 4), (New-Object Text.UTF8Encoding($false)))
Write-Output "BIST: $($out.Count) hisse yazildi, $fail basarisiz, son tarih $last"
