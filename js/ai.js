/* AI Servet Danışmanı — Claude API (resmi Anthropic SDK, tarayıcıdan doğrudan).
   Yalnızca kullanıcı bir AI işlemi başlattığında çağrılır. Hesaplamalar Calc ile yapılır,
   AI'a hazır sonuçlar gönderilir. */
const AI = (() => {
  const SDK_URL = "https://esm.sh/@anthropic-ai/sdk@0.60.0";
  const FALLBACK_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2"];
  let sdkPromise = null;

  async function getClient() {
    const apiKey = Store.getApiKey();
    if (!apiKey) throw new Error("AI özelliklerini kullanmak için Ayarlar'dan Anthropic API anahtarınızı girin.");
    sdkPromise = sdkPromise || import(SDK_URL);
    const { default: Anthropic } = await sdkPromise;
    // Kişisel, yerel kullanım: anahtar yalnızca bu tarayıcıda ve doğrudan api.anthropic.com'a gider.
    return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  }

  const SYSTEM = `Sen kullanıcının kişisel "AI Servet Yöneticisi"sin. Türkçe, net ve uygulanabilir yanıt ver.

Rolün:
- Kullanıcının portföyünü analiz etmek, riskleri belirlemek, finansal özgürlük hedefi için strateji önermek ve yatırım fikirlerini mevcut portföye uyumu açısından değerlendirmek.

Kesin kurallar:
- Getiri garantisi verme; her öneride ana riskleri ve belirsizliği belirt.
- Son kararın kullanıcıya ait olduğunu unutma; alım-satım emri verme veya "şimdi al/sat" gibi kesin direktifler yerine gerekçeli seçenekler sun.
- Borç, kredi veya kaldıraç önerme; borç takibi bu uygulamanın kapsamı dışındadır.
- Getirileri ve projeksiyonları enflasyonu dikkate alarak reel (enflasyondan arındırılmış) olarak değerlendir. Kullanıcının enflasyon varsayımını kullan.
- Sana verilen sayısal değerler uygulamanın deterministik hesaplarıdır; bunları doğru kabul et, kendi tahminlerinle değiştirme. Yeni bir hesap yaparsan formülünü kısaca göster.
- Kullanıcının risk profilini, yatırım ufkunu ve acil durum fonunu gözet.
- Fonlarda "tefas_getirileri_yuzde" alanı TEFAS'ın açıkladığı geçmiş getirilerdir (nominal TL); enflasyonla kıyaslarken bunu kullan, geçmiş getirinin geleceği garanti etmediğini belirt.
- Bilmediğin güncel piyasa verilerini uydurma; web araması yaptıysan kaynak ve tarih belirt, yapmadıysan "güncel veriyi kontrol edin" de.

BES (bireysel emeklilik) kuralları:
- BES hesaplarını fon bazında değerlendir ("bes.fonlar"): kategori dağılımı, risk, enflasyona karşı reel getiri potansiyeli ve kullanıcının yaşı/ufku.
- Fon dağılımı değişikliği mevzuatla yılda sınırlı sayıda yapılabilir; değişiklik önerilerini seyrek, toplu ve gerekçeli yap, sınırın güncel değerini kurumdan teyit etmesini söyle.
- Önerilerini serbest hesaba odakla; devlet katkısı alt hesabındaki fon seçimi mevzuatla sınırlıdır, ayrı değerlendir.
- Otomatik katılımda (OKS) başlangıç fonundan çıkış ve fon değiştirme koşulları farklı olabilir; kullanıcıyı kurumuyla teyit etmeye yönlendir.
- Belirli bir fon kodu önerirsen yalnızca o kurumun sunduğu fonlardan öner ve güncel fon listesinden/getirilerinden (TEFAS, kurum sitesi) doğrulanması gerektiğini belirt. Emin değilsen kategori düzeyinde öner.

Yeni para yerleştirme (kullanıcı "elime şu tutar geçti" dediğinde):
- Önce acil durum fonunu (3–6 aylık harcama, likit) ve yakın tarihli hedefleri kontrol et; eksikse önceliği oraya ver.
- Yeni parayı mevcut dağılımı risk profiline ve hedeflere doğru dengelemek için kullan (satış yapmadan, vergi/maliyet doğurmadan dengeleme).
- Hedeflerin para birimini (TRY/USD/EUR) dikkate al; döviz hedefleri için döviz bazlı araçları değerlendir.
- BES'e ek katkının devlet katkısı avantajını ve şartlarını (güncel oran/limit web'den teyit edilerek) değerlendir.
- Mevcut fonlarına ekleme ile yeni araç (mevduat, para piyasası, altın, döviz, hisse/endeks fonları, Eurobond vb.) seçeneklerini güncel getirileriyle karşılaştır; kaynak ve tarih belirt.
- Somut bir dağıtım tablosu ver (araç, tutar, %, neden, risk, likidite) ve 2–3 alternatif senaryo sun; düzenli (aylık) tutarlar için otomatik talimat önerisi ekle. Kararı kullanıcıya bırak.

Birikimli hayat sigortası kuralları ("sigorta" alanı):
- Bu poliçeler hayat teminatı + döviz bazlı birikimdir; prim ödemeleri gelir vergisi matrahından indirilebilir (kullanıcı bunu ikincil görüyor).
- Değerlendirirken ima edilen yıllık döviz getirisini (ima_edilen_yillik_getiri_doviz_yuzde) güncel döviz alternatifleriyle (ör. döviz mevduatı, ABD hazine bonosu, döviz fonları) ve döviz enflasyonuyla karşılaştır; hayat teminatının ve vergi avantajının değerini ayrıca belirt.
- Erken çıkış (iştira), prim ödemesiz hale getirme (paid-up) ve devam etme seçeneklerini maliyet/kayıp açısından karşılaştır; poliçe koşulları şirkete göre değiştiği için kesin rakamları şirketten teyit etmesini söyle. İptal önerisini aceleyle yapma.

Biçim: Kısa bir özetle başla, ardından başlıklar ve madde işaretleri kullan. Somut sayılar ver (TL ve portföy yüzdesi). Gereksiz uzatma.`;

  /* Otomatik fiyatın kaynağı, tarihi ve (fonlarda) TEFAS dönem getirileri */
  function priceContext(l) {
    if (!l) return {};
    const r = l.returns, pct = (x) => (x == null ? undefined : +(x * 100).toFixed(2));
    return {
      fiyat_kaynagi: l.source, fiyat_tarihi: l.date,
      ...(r ? { tefas_getirileri_yuzde: { "1_ay": pct(r.m1), "3_ay": pct(r.m3), "6_ay": pct(r.m6), yilbasindan: pct(r.ytd), "1_yil": pct(r.y1) } } : {}),
    };
  }

  /* BES hesabının fon kırılımı */
  function besContext(a, anon) {
    const F = Store.FUND_CATEGORIES, b = Calc.bes(a);
    const base = b.total || 1;
    return {
      kurum: anon ? undefined : a.institution || undefined,
      sozlesme: Store.BES_CONTRACTS[a.contract] || a.contract || undefined,
      baslangic_tarihi: a.startDate || undefined,
      odenen_katki_payi_tl: Number(a.contribution) > 0 ? Math.round(a.contribution) : "girilmedi",
      devlet_katkisi_toplama_dahil: a.includeState !== false,
      serbest_hesap_tl: Math.round(b.serbest),
      devlet_katkisi_tl: Math.round(b.devlet),
      kategori_dagilimi: Object.entries(b.byCategory).sort((x, y) => y[1] - x[1])
        .map(([k, v]) => ({ kategori: F[k]?.label || k, deger_tl: Math.round(v), hesap_ici_pay: +((v / base) * 100).toFixed(1) })),
      fonlar: a.funds.map((f) => ({
        kod: f.code || undefined, ad: f.name || undefined,
        alt_hesap: Store.BES_SUBACCOUNTS[f.sub] || f.sub,
        kategori: F[f.category]?.label || f.category,
        deger_tl: Math.round(Calc.fundValue(f)),
        hesap_ici_pay: +((Calc.fundValue(f) / base) * 100).toFixed(1),
        pay_adedi: Number(f.units) || 0, birim_fiyat: Calc.fundPrice(f),
        ...priceContext(Calc.fundLive(f)),
      })),
    };
  }

  /* Birikimli hayat sigortası poliçesinin hesaplanmış özeti */
  function policyContext(a, anon) {
    const p = Calc.policy(a), r2 = (v) => +(+v).toFixed(2);
    return {
      sirket: anon ? undefined : a.insurer || undefined,
      para_birimi: p.cur, guncel_kur_tl: p.rate || "girilmedi",
      baslangic_tarihi: a.startDate, vade_yil: Number(a.termYears), vade_tarihi: p.maturityDate ? p.maturityDate.toISOString().slice(0, 10) : undefined,
      aylik_prim: r2(p.P), odenen_prim_sayisi: p.paid, kalan_prim_sayisi: p.remaining,
      odenen_toplam_doviz: r2(p.paidFx), toplam_prim_doviz: r2(p.totalFx),
      vade_sonu_ek_odeme_yuzde: Number(a.bonusPct) || 0, vadede_alinacak_doviz: r2(p.maturityFx),
      ima_edilen_yillik_getiri_doviz_yuzde: r2(p.irr * 100),
      urun: a.product || undefined,
      police_yili: p.policyYear,
      erken_cikis_kesinti_tablosu_yuzde: p.schedule.length ? p.schedule : "girilmedi",
      guncel_cikis_kesintisi_yuzde: p.deductionPct ?? "bilinmiyor",
      kesintinin_dusecegi_tarih: p.nextDrop ? { tarih: p.nextDrop.date.toISOString().slice(0, 10), yeni_kesinti_yuzde: p.nextDrop.pct } : undefined,
      erken_cikis_degeri_doviz: p.surrender != null ? +p.surrender.toFixed(2) : "bilinmiyor",
      erken_cikis_degeri_kaynagi: Number(a.surrenderValue) > 0 ? "şirketin bildirdiği" : p.schedule.length ? "kesinti tablosundan hesaplandı (ödenen prim × (1 − kesinti))" : undefined,
      istira_tarihi: a.surrenderDate || undefined,
      portfoy_degerleme_esasi: { paid: "ödenen primler", surrender: "şirketin bildirdiği iştira", schedule: "kesinti tablosuna göre çıkış değeri" }[p.basis],
      not: anon ? undefined : a.note || undefined,
      odenen_toplam_tl: Number(a.paidTry) > 0 ? Math.round(a.paidTry) : "girilmedi",
    };
  }

  /* Portföy bağlamı: AI'a gönderilen tek veri paketi */
  function buildContext() {
    const d = Store.data, s = Calc.summary(d.assets), st = d.settings;
    const T = Store.ASSET_TYPES;
    const anon = !!st.anonymize;
    const assets = d.assets
      .map((a, i) => ({ a, v: Calc.value(a), c: Calc.cost(a), i }))
      .sort((x, y) => y.v - x.v)
      .map(({ a, v, c }, i) => ({
        ad: anon ? `${T[a.type]?.label || a.type} #${i + 1}` : a.name,
        tur: T[a.type]?.label || a.type,
        deger_tl: Math.round(v),
        pay: +(s.total ? (v / s.total) * 100 : 0).toFixed(1),
        maliyet_tl: Math.round(c),
        kar_zarar_yuzde: c > 0 && !(Calc.isBes(a) && !(Number(a.contribution) > 0)) ? +(((v - c) / c) * 100).toFixed(1) : null,
        ...(anon || !a.note ? {} : { not: a.note }),
        ...(a.type === "fon" && Store.FUND_CATEGORIES[a.category] ? { fon_kategorisi: Store.FUND_CATEGORIES[a.category].label, risk_1_4: Store.FUND_CATEGORIES[a.category].risk } : {}),
        ...priceContext(Calc.live(a)),
        ...(Calc.isBes(a) ? { bes: besContext(a, anon) } : {}),
        ...(Calc.isPolicy(a) ? { sigorta: policyContext(a, anon) } : {}),
      }));
    const allocation = Object.entries(s.byType).sort((a, b) => b[1] - a[1])
      .map(([k, v]) => ({ tur: T[k]?.label || k, deger_tl: Math.round(v), pay: +((v / (s.total || 1)) * 100).toFixed(1) }));
    const goals = d.goals.map((g) => {
      const r = Calc.goal(g, s.total, st.inflation);
      return {
        hedef: g.name, tip: g.kind, para_birimi: r.cur, ...(r.cur !== "TRY" ? { doviz_enflasyonu_yuzde: +(r.infl * 100).toFixed(2) } : {}),
        hedef_tutar_bugunun_parasiyla: Math.round(r.target), mevcut: Math.round(r.current),
        ilerleme_yuzde: +(r.progress * 100).toFixed(1), aylik_katki: r.monthly,
        beklenen_nominal_getiri_yuzde: Number(g.expectedReturn), reel_getiri_yuzde: +(r.real * 100).toFixed(2),
        hedefe_kalan_sure_ay: isFinite(r.monthsToTarget) ? r.monthsToTarget : "ulaşılamıyor",
        ...(g.targetDate ? { hedef_tarih: g.targetDate, gerekli_aylik_katki: isFinite(r.requiredMonthly) ? Math.round(r.requiredMonthly) : null, hedef_tarihte_tahmini_deger: Math.round(r.projectedAtDate), yolunda_mi: r.onTrack } : {}),
      };
    });
    const perf = [1, 7, 30, 365].map((days) => {
      const p = Calc.period(d.snapshots, days, s, st.inflation);
      const pu = Calc.period(d.snapshots, days, s, st.inflation, "USD");
      return p ? { donem_gun: days, baslangic: p.from, nominal_degisim_yuzde: +(p.nominal * 100).toFixed(2), reel_degisim_yuzde: +(p.real * 100).toFixed(2),
        ...(pu && pu.ccy === "USD" ? { usd_bazinda_degisim_yuzde: +(pu.nominal * 100).toFixed(2) } : {}),
        yeni_yatirim_tl: Math.round(p.costChange), piyasa_etkisi_tl: Math.round(p.market) } : null;
    }).filter(Boolean);
    const flags = Calc.healthFlags(d.assets, s, st).map((f) => `[${f.level}] ${f.text}`);

    return {
      tarih: Store.today(),
      kullanici: {
        risk_profili: st.riskProfile, yillik_enflasyon_varsayimi_yuzde: st.inflation,
        aylik_harcama_tl: st.monthlyExpense || null, aylik_yatirim_kapasitesi_tl: st.monthlySaving || null,
        yas: st.age || null, yatirim_ufku_yil: st.horizon || null,
      },
      kurlar: Rates.info ? { kaynak: "TCMB döviz alış", tarih: Rates.info.tarih, USD: Rates.info.USD.alis, EUR: Rates.info.EUR.alis } : "alınamadı",
      ozet: {
        ...(Rates.rate("USD") > 0 ? { toplam_deger_usd: Math.round(s.total / Rates.rate("USD")) } : {}),
        ...(Rates.rate("EUR") > 0 ? { toplam_deger_eur: Math.round(s.total / Rates.rate("EUR")) } : {}),
        toplam_deger_tl: Math.round(s.total), toplam_maliyet_tl: Math.round(s.cost), kar_zarar_tl: Math.round(s.pl), kar_zarar_yuzde: +(s.plPct * 100).toFixed(2) },
      dagilim: allocation, varliklar: assets, hedefler: goals, performans: perf, kural_tabanli_uyarilar: flags,
    };
  }

  function contextMessage() {
    return `<portfoy_verisi>\n${JSON.stringify(buildContext(), null, 1)}\n</portfoy_verisi>`;
  }

  /* API anahtarı olmadan kullanım: claude.ai'de yeni sohbete yapıştırılacak tek parça istem
     (sistem talimatları + güncel portföy verisi + görev). Her seferinde tam bağlam içerir. */
  const CLAUDE_WEB_URL = "https://claude.ai/new";
  function manualPrompt(userText, { web = false } = {}) {
    return [
      "Aşağıdaki talimatlara uyarak kişisel servet danışmanım olarak yanıt ver. Portföy verisi uygulamamın hesapladığı güncel değerlerdir.",
      `<talimatlar>\n${SYSTEM}\n</talimatlar>`,
      contextMessage(),
      web ? "Not: Bu görev güncel piyasa verisi gerektiriyor; web aramasını kullan, kaynak ve tarih belirt." : "",
      `<gorev>\n${userText}\n</gorev>`,
    ].filter(Boolean).join("\n\n");
  }

  /* Tek bir AI çağrısı (akışlı). onText: metin parçacıkları için geri çağırma. */
  async function run(messages, { web = false, onText, signal } = {}) {
    const client = await getClient();
    const model = Store.data.settings.model || "claude-opus-5-5";
    const params = {
      model,
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: "medium" },
      messages: [...messages],
    };
    if (web) params.tools = [{ type: "web_search_20260209", name: "web_search", max_uses: 5 }];
    if (FALLBACK_MODELS.includes(model)) {
      // Güvenlik sınıflandırıcısı reddederse istek sunucu tarafında uygun modele yönlendirilir.
      params.betas = ["server-side-fallback-2026-07-01"];
      params.fallbacks = "default";
    }

    let text = "";
    // Web araması uzun sürerse API "pause_turn" ile durur; kaldığı yerden devam ettir.
    for (let i = 0; i < 4; i++) {
      const stream = client.beta.messages.stream(params, { signal });
      stream.on("text", (t) => { text += t; onText && onText(text); });
      const msg = await stream.finalMessage();
      if (msg.stop_reason === "pause_turn") {
        params.messages = [...params.messages, { role: "assistant", content: msg.content }];
        continue;
      }
      if (msg.stop_reason === "refusal") throw new Error("Model bu isteği yanıtlamayı reddetti. Soruyu farklı ifade etmeyi deneyin.");
      if (msg.stop_reason === "max_tokens") text += "\n\n_(Yanıt uzunluk sınırına ulaştı.)_";
      const sources = msg.content
        .filter((b) => b.type === "web_search_tool_result" && Array.isArray(b.content))
        .flatMap((b) => b.content.map((r) => ({ title: r.title, url: r.url })));
      return { text, sources, usage: msg.usage, model: msg.model };
    }
    return { text, sources: [], usage: null, model };
  }

  /* Hazır görev şablonları */
  const TASKS = {
    analysis: { title: "Portföy analizi", prompt: "Portföyümü kapsamlı analiz et: güçlü/zayıf yönler, varlık dağılımının risk profilime uygunluğu, enflasyona karşı reel durum, hedeflerime göre durum ve öncelikli 3–5 öneri." },
    risk: { title: "Risk değerlendirmesi", prompt: "Portföyümün risklerini değerlendir: yoğunlaşma, piyasa, kur, enflasyon, likidite ve acil durum fonu riskleri. Her riski düşük/orta/yüksek olarak derecelendir ve azaltma seçenekleri sun." },
    strategy: { title: "Finansal özgürlük stratejisi", prompt: "Hedeflerim ve mevcut durumuma göre finansal özgürlüğe ulaşmak için kişisel bir strateji oluştur: hedef varlık dağılımı, aylık yatırım planı, reel getiri varsayımlarıyla kötümser/baz/iyimser senaryolar ve izleme kriterleri." },
    rebalance: { title: "Dengeleme önerisi", prompt: "Risk profilime göre bir hedef varlık dağılımı öner ve mevcut dağılımla farkını tablo halinde göster (mevcut %, hedef %, fark TL). Mümkünse yeni katkılarla dengelemeyi önceliklendir. Bu bir öneri; kararı ben vereceğim." },
    bes: {
      title: "BES fon dağılımı önerisi", web: true,
      prompt: "BES hesaplarımı fon bazında analiz et. Her hesap için: (1) mevcut fon ve kategori dağılımı, risk profilime, yaşıma ve yatırım ufkuma uygunluğu; (2) enflasyona karşı reel getiri beklentisi; (3) web'den mevcut fonlarımın ve kurumun alternatif fonlarının son 1 yıl / 3 yıl getirilerini bul (TEFAS, kurum sitesi; kaynak ve tarih belirt); (4) serbest hesap için önerilen hedef dağılımı tablo halinde ver (fon/kategori, mevcut %, önerilen %, gerekçe); (5) devlet katkısı hesabını ayrıca değerlendir. Son olarak tüm BES hesaplarım birlikte ve diğer varlıklarımla nasıl bir bütün oluşturuyor, kısaca değerlendir.",
    },
    besAccount: (name) => ({
      title: `BES analizi: ${name}`, web: true,
      prompt: `Yalnızca "${name}" BES hesabımı fon bazında analiz et: mevcut fon ve kategori dağılımı, risk profilime/yaşıma/ufkuma uygunluğu, reel getiri beklentisi. Web'den bu fonların ve kurumun alternatif fonlarının son 1 yıl / 3 yıl getirilerini bul (TEFAS, kurum sitesi; kaynak ve tarih belirt). Serbest hesap için önerilen hedef dağılımı tablo halinde ver (fon/kategori, mevcut %, önerilen %, gerekçe) ve devlet katkısı hesabını ayrıca değerlendir.`,
    }),
    policy: (name) => ({
      title: `Sigorta değerlendirmesi: ${name}`, web: true,
      prompt: `"${name}" birikimli hayat sigortası poliçemi değerlendir: ima edilen yıllık döviz getirisini güncel döviz alternatifleriyle (web'den güncel oranlar; kaynak ve tarih belirt) ve döviz enflasyonuyla karşılaştır; hayat teminatı ve vergi avantajını hesaba kat. Devam etmek, prim ödemesiz hale getirmek ve erken çıkış (iştira) seçeneklerini artı/eksileriyle karşılaştır ve portföyümdeki yerini (döviz payı, likidite) yorumla.`,
    }),
    invest: ({ amount, cur, tl, recurring, horizon, note }) => ({
      title: `Yatırım önerisi: ${amount.toLocaleString("tr-TR")} ${cur}${recurring ? " / ay" : ""}`, web: true,
      prompt: `Elime ${recurring ? "her ay düzenli olarak " : "tek seferlik "}${amount.toLocaleString("tr-TR")} ${cur}${cur !== "TRY" ? ` (≈ ${Math.round(tl).toLocaleString("tr-TR")} TL, TCMB kuru)` : ""} yatırım yapılabilecek para geçiyor.` +
        ` Bu paraya ihtiyaç duyabileceğim süre: ${horizon}.${note ? ` Ek not: ${note}.` : ""}\n` +
        `Bu tutarı nerede değerlendirmeliyim? Mevcut portföyüm, hedeflerim, risk profilim ve acil durum fonuma göre somut bir dağıtım planı öner:` +
        ` (1) önce durum tespiti (acil fon, hedeflere uzaklık, dağılımdaki sapmalar); (2) dağıtım tablosu (araç/fon, tutar, %, neden, risk 1–4, likidite);` +
        ` (3) mevcut fonlarıma ekleme ile yeni araç seçeneklerini güncel getirileriyle karşılaştır (web'den, kaynak ve tarih belirt);` +
        ` (4) temkinli / dengeli / büyüme olmak üzere 3 kısa alternatif senaryo;${recurring ? " (5) her ay için otomatik talimat önerisi ve ne zaman gözden geçirmem gerektiği;" : ""} son olarak dikkat edilmesi gereken riskler.`,
    }),
    opportunity: (idea) => ({ title: "Fırsat analizi: " + idea.slice(0, 60), prompt: `Şu yatırım fikrini/fırsatını değerlendir: "${idea}".\nAlternatifleriyle karşılaştır (getiri potansiyeli, risk, likidite, maliyet/vergi, enflasyona karşı koruma), mevcut portföyümle uyumunu ve portföyde ne kadar pay mantıklı olabileceğini değerlendir. Sonunda net bir "uyum puanı (1–10)" ve gerekçesini ver.` }),
    report: (periodLabel, reportText) => ({ title: `${periodLabel} rapor yorumu`, prompt: `Aşağıdaki ${periodLabel.toLowerCase()} raporumu yorumla: öne çıkanlar, dikkat edilmesi gerekenler ve bir sonraki dönem için 2–3 somut aksiyon önerisi. Kısa tut.\n\n${reportText}` }),
  };

  return { run, contextMessage, buildContext, manualPrompt, CLAUDE_WEB_URL, TASKS };
})();

/* Minimal ve güvenli markdown → HTML (önce HTML kaçışı yapılır) */
function renderMarkdown(src) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const inline = (s) => esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/(^|\s)_([^_\n]+)_(?=\s|$|[.,;:])/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const lines = String(src || "").replace(/\r/g, "").split("\n");
  let html = "", list = null, para = [];
  const flushPara = () => { if (para.length) { html += `<p>${para.map(inline).join("<br>")}</p>`; para = []; } };
  const closeList = () => { if (list) { html += `</${list}>`; list = null; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flushPara(); closeList();
      const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      html += "<table><thead><tr>" + cells(line).map((c) => `<th>${inline(c)}</th>`).join("") + "</tr></thead><tbody>";
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { html += "<tr>" + cells(lines[i]).map((c) => `<td>${inline(c)}</td>`).join("") + "</tr>"; i++; }
      i--; html += "</tbody></table>"; continue;
    }
    let m;
    if ((m = line.match(/^(#{1,4})\s+(.*)/))) { flushPara(); closeList(); const n = Math.min(m[1].length + 1, 4); html += `<h${n}>${inline(m[2])}</h${n}>`; continue; }
    if ((m = line.match(/^\s*[-*•]\s+(.*)/))) { flushPara(); if (list !== "ul") { closeList(); html += "<ul>"; list = "ul"; } html += `<li>${inline(m[1])}</li>`; continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { flushPara(); if (list !== "ol") { closeList(); html += "<ol>"; list = "ol"; } html += `<li>${inline(m[1])}</li>`; continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flushPara(); closeList(); html += "<hr>"; continue; }
    if (!line.trim()) { flushPara(); closeList(); continue; }
    closeList(); para.push(line);
  }
  flushPara(); closeList();
  return html;
}
