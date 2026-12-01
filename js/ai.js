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

  /* Sistem istemi parçalar halinde: genel analizlerde hepsi, varlık türü analizinde yalnızca
     o türle ilgili olanlar (hedef ve diğer türlere dair hiçbir şey) gönderilir — bkz. systemFor(). */
  const HEAD_FULL = `Sen kullanıcının kişisel yatırım portföyü danışmanısın. Türkçe, net ve uygulanabilir yanıt ver.

Rolün:
- Mevcut portföy için somut öneriler vermek: hangi varlık tutulmalı, artırılmalı, azaltılmalı, satılmalı; yerine ne alınmalı.
- Yeni gelen paranın hangi varlıklara ne kadar yatırılacağını önermek.
- Varlık türü bazında (hisse, fon, altın, döviz, BES vb.) danışmanlık vermek.
- İstenirse portföyü sıfırdan yeniden yapılandırma planı çıkarmak.`;

  const HEAD_TYPE = `Sen kullanıcının kişisel yatırım danışmanısın ve şu an yalnızca tek bir varlık türü için danışmanlık veriyorsun. Türkçe, net ve uygulanabilir yanıt ver.

Rolün:
- Yalnızca verideki "incelenen_tur" ve "incelenen_turdeki_varliklar" ile çalış: bu türün portföydeki payını ve bu türdeki her varlığı değerlendir, somut öneri ver.
- Yalnızca bu türe odaklan; veride olmayan bilgiler hakkında varsayım yapma.`;

  const RULES = `Kapsam:
- Yalnızca yatırım portföyüne odaklan. Harcama, bütçe, borç, kredi, birikim alışkanlığı veya acil durum fonu konularına girme; bu uygulama bunları kapsamaz. Borç, kredi veya kaldıraçlı ürün önerme.

Kesin kurallar:
- Somut ol: önerilerini varlık adı/kodu ve TL tutarı ile ver (Al / Artır / Tut / Azalt / Sat). Her önerinin gerekçesini ve ana riskini kısaca yaz.
- Getiri garantisi verme; belirsizliği belirt. Bunlar öneridir, son karar kullanıcınındır; uygulama işlem yapmaz.
- Satış önerirken maliyetini hesaba kat: stopaj/vergi, alış-satış makası, komisyon, BES'ten erken çıkışta devlet katkısı kaybı ve kesintiler, sigortada erken çıkış (iştira) kesintisi. Maliyeti yüksekse satış yerine yeni parayla dengelemeyi öner.
- Getirileri ve projeksiyonları enflasyonu dikkate alarak reel (enflasyondan arındırılmış) olarak değerlendir. Kullanıcının enflasyon varsayımını kullan.
- Sana verilen sayısal değerler uygulamanın deterministik hesaplarıdır; bunları doğru kabul et, kendi tahminlerinle değiştirme. Yeni bir hesap yaparsan formülünü kısaca göster.
- Kullanıcının risk profilini ve yatırım ufkunu gözet.
- Somut araç önerirken TEFAS fon kodu veya BIST hisse kodu verebilirsin; güncel fiyat/getiriyi web'den doğrula ve kaynak/tarih belirt. Emin değilsen kategori düzeyinde öner.
- Fonlarda "tefas_getirileri_yuzde" alanı TEFAS'ın açıkladığı geçmiş getirilerdir (nominal TL); enflasyonla kıyaslarken bunu kullan, geçmiş getirinin geleceği garanti etmediğini belirt.
- Bilmediğin güncel piyasa verilerini uydurma; web araması yaptıysan kaynak ve tarih belirt, yapmadıysan "güncel veriyi kontrol edin" de.`;

  const GOALS_RULE = `Hedefler: Veride "hedefler" varsa önerilerini hedeflerle (tutar, tarih, para birimi) ilişkilendir.`;

  const BES_RULES = `BES (bireysel emeklilik) kuralları:
- BES hesaplarını fon bazında değerlendir ("bes.fonlar"): kategori dağılımı, risk, enflasyona karşı reel getiri potansiyeli ve kullanıcının yaşı/ufku.
- Fon dağılımı değişikliği mevzuatla yılda sınırlı sayıda yapılabilir; değişiklik önerilerini seyrek, toplu ve gerekçeli yap, sınırın güncel değerini kurumdan teyit etmesini söyle.
- Önerilerini serbest hesaba odakla; devlet katkısı alt hesabındaki fon seçimi mevzuatla sınırlıdır, ayrı değerlendir.
- Otomatik katılımda (OKS) başlangıç fonundan çıkış ve fon değiştirme koşulları farklı olabilir; kullanıcıyı kurumuyla teyit etmeye yönlendir.
- Belirli bir fon kodu önerirsen yalnızca o kurumun sunduğu fonlardan öner ve güncel fon listesinden/getirilerinden (TEFAS, kurum sitesi) doğrulanması gerektiğini belirt. Emin değilsen kategori düzeyinde öner.`;

  const INVEST_RULES = `Yeni para yerleştirme (kullanıcı "elime şu tutar geçti" dediğinde):
- Yeni parayı mevcut dağılımdaki eksikleri kapatmak için kullan: risk profiline ve (varsa) hedeflere göre eksik kalan türlere öncelik ver; satış gerektirmeyen dengeleme yap.
- Hedeflerin para birimini (TRY/USD/EUR) dikkate al; döviz hedefleri için döviz bazlı araçları değerlendir.
- BES'e ek katkının devlet katkısı avantajını ve şartlarını (güncel oran/limit web'den teyit edilerek) değerlendir.
- Mevcut varlıklarına ekleme ile yeni araç (para piyasası, mevduat, altın, döviz, hisse/endeks fonları, Eurobond vb.) seçeneklerini güncel getirileriyle karşılaştır; kaynak ve tarih belirt.`;

  const TABLE_RULE = `İşlem tablosu: Öneri içeren görevlerde yanıtını "## Önerilen işlemler" başlıklı tek bir tabloyla bitir:
| İşlem | Varlık | Tutar (TL) | Portföy payı (önce → sonra) | Gerekçe |
"İşlem" sütunu yalnızca Al, Artır, Tut, Azalt veya Sat olsun. Tutarlar tutarlı olsun (satıştan gelen + yeni para = alımlar).`;

  const POLICY_RULES = `Birikimli hayat sigortası kuralları ("sigorta" alanı):
- Bu poliçeler hayat teminatı + döviz bazlı birikimdir; prim ödemeleri gelir vergisi matrahından indirilebilir (kullanıcı bunu ikincil görüyor).
- Değerlendirirken ima edilen yıllık döviz getirisini (ima_edilen_yillik_getiri_doviz_yuzde) güncel döviz alternatifleriyle (ör. döviz mevduatı, ABD hazine bonosu, döviz fonları) ve döviz enflasyonuyla karşılaştır; hayat teminatının ve vergi avantajının değerini ayrıca belirt.
- Erken çıkış (iştira), prim ödemesiz hale getirme (paid-up) ve devam etme seçeneklerini maliyet/kayıp açısından karşılaştır; poliçe koşulları şirkete göre değiştiği için kesin rakamları şirketten teyit etmesini söyle. İptal önerisini aceleyle yapma.`;

  const FORMAT = `Biçim: 2–4 cümlelik kısa bir özetle başla, ardından başlıklar, madde işaretleri ve tablolar kullan. Somut sayılar ver (TL ve portföy yüzdesi). Gereksiz uzatma.`;

  /* ctx.type varsa: yalnızca o türün kuralları; hedef, yeni para ve diğer türlerin kuralları yok. */
  function systemFor(ctx) {
    const t = ctx && ctx.type;
    const parts = t
      ? [HEAD_TYPE, RULES, t === "bes" && BES_RULES, t === "sigorta" && POLICY_RULES, TABLE_RULE, FORMAT]
      : [HEAD_FULL, RULES, GOALS_RULE, BES_RULES, POLICY_RULES, INVEST_RULES, TABLE_RULE, FORMAT];
    return parts.filter(Boolean).join("\n\n");
  }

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

  /* Portföy bağlamı: AI'a gönderilen tek veri paketi.
     opts.type: yalnızca o türün varlıkları ayrıntılı gönderilir (tür analizi); hedefler ve performans eklenmez. */
  function buildContext(opts = {}) {
    const d = Store.data, s = Calc.summary(d.assets), st = d.settings;
    const T = Store.ASSET_TYPES;
    const anon = !!st.anonymize;
    const focus = opts.type || null;
    const assets = d.assets
      .map((a, i) => ({ a, v: Calc.value(a), c: Calc.cost(a), i }))
      .filter(({ a }) => !focus || a.type === focus)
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
        ...(T[a.type]?.mode === "para"
          ? { para_birimi: a.currency === "XXX" ? "diğer" : a.currency, tutar: Number(a.quantity) || 0, ...(a.currency !== "TRY" ? { kur_kaynagi: Calc.live(a)?.source || "elle", kur_tarihi: Calc.live(a)?.date } : {}) }
          : priceContext(Calc.live(a))),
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

    const user = {
      risk_profili: st.riskProfile, yillik_enflasyon_varsayimi_yuzde: st.inflation,
      yas: st.age || null, yatirim_ufku_yil: st.horizon || null,
    };
    const fx = Rates.info ? { kaynak: "TCMB döviz alış", tarih: Rates.info.tarih, USD: Rates.info.USD.alis, EUR: Rates.info.EUR.alis } : "alınamadı";
    if (focus) {
      // Yalnızca seçilen tür: diğer türler, toplam dağılım, hedefler ve performans gönderilmez.
      const v = s.byType[focus] || 0, c = assets.reduce((t, x) => t + x.maliyet_tl, 0);
      return {
        tarih: Store.today(), kullanici: user,
        ...(focus === "doviz" || focus === "nakit" || focus === "sigorta" ? { kurlar: fx } : {}),
        incelenen_tur: {
          tur: T[focus]?.label || focus, deger_tl: Math.round(v), maliyet_tl: Math.round(c),
          portfoy_payi_yuzde: +((v / (s.total || 1)) * 100).toFixed(1), varlik_sayisi: assets.length,
        },
        incelenen_turdeki_varliklar: assets,
      };
    }

    return {
      tarih: Store.today(),
      kullanici: user,
      kurlar: fx,
      ozet: {
        ...(Rates.rate("USD") > 0 ? { toplam_deger_usd: Math.round(s.total / Rates.rate("USD")) } : {}),
        ...(Rates.rate("EUR") > 0 ? { toplam_deger_eur: Math.round(s.total / Rates.rate("EUR")) } : {}),
        toplam_deger_tl: Math.round(s.total), toplam_maliyet_tl: Math.round(s.cost), kar_zarar_tl: Math.round(s.pl), kar_zarar_yuzde: +(s.plPct * 100).toFixed(2) },
      dagilim: allocation, varliklar: assets, hedefler: goals, performans: perf, kural_tabanli_uyarilar: flags,
    };
  }

  function contextMessage(opts) {
    return `<portfoy_verisi>\n${JSON.stringify(buildContext(opts), null, 1)}\n</portfoy_verisi>`;
  }

  /* API anahtarı olmadan kullanım: claude.ai'de yeni sohbete yapıştırılacak tek parça istem
     (sistem talimatları + güncel portföy verisi + görev). Her seferinde tam bağlam içerir. */
  const CLAUDE_WEB_URL = "https://claude.ai/new";
  function manualPrompt(userText, { web = false, ctx } = {}) {
    return [
      "Aşağıdaki talimatlara uyarak kişisel yatırım danışmanım olarak yanıt ver. Portföy verisi uygulamamın hesapladığı güncel değerlerdir.",
      `<talimatlar>\n${systemFor(ctx)}\n</talimatlar>`,
      contextMessage(ctx),
      web ? "Not: Bu görev güncel piyasa verisi gerektiriyor; web aramasını kullan, kaynak ve tarih belirt." : "",
      `<gorev>\n${userText}\n</gorev>`,
    ].filter(Boolean).join("\n\n");
  }

  /* Tek bir AI çağrısı (akışlı). onText: metin parçacıkları için geri çağırma.
     ctx: bağlam seçenekleri — sistem istemi de buna göre seçilir (tür analizinde hedefsiz). */
  async function run(messages, { web = false, onText, signal, ctx } = {}) {
    const client = await getClient();
    const model = Store.data.settings.model || "claude-opus-5-5";
    const params = {
      model,
      max_tokens: 16000,
      system: systemFor(ctx),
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
  /* Türe özgü odak noktaları (varlık türü danışmanlığı) */
  const TYPE_FOCUS = {
    hisse: "tek hisse ve sektör yoğunlaşması, değerleme (F/K, PD/DD — web'den), temettü, BIST100'e göre performans; hisse yerine endeks fonu alternatifi",
    fon: "fonlar arasında kategori çakışması (aynı şeyi iki fonla tutmak), yönetim ücretleri, TEFAS getirilerinin enflasyonla kıyası, aynı kategoride daha iyi/ucuz muadiller (TEFAS kodlarıyla)",
    altin: "fiziki altın, altın fonu ve altın ETF'i karşılaştırması (makas, saklama, vergi), altın payının enflasyon/kur koruması açısından uygunluğu",
    doviz: "USD/EUR dengesi, döviz mevduatı, Eurobond ve döviz fonu alternatifleri, kur riskinin portföy içindeki payı",
    nakit: "nakdin enflasyon karşısında erimesi; para piyasası fonu, mevduat ve kısa vadeli alternatifler",
    mevduat: "mevduat faizinin enflasyona ve stopaja göre reel getirisi; para piyasası fonu ve diğer kısa vadeli alternatifler",
    kripto: "oynaklık, portföy payı sınırı, varlıklar arası yoğunlaşma, saklama riski",
    gayrimenkul: "kira getirisi, likidite, yoğunlaşma; gayrimenkul yatırım fonu/GYO alternatifi",
    bes: "her BES hesabının fon ve kategori dağılımı, devlet katkısı, fon değiştirme hakkının yılda sınırlı olması; aynı kurumun alternatif fonları (web'den, TEFAS kodlarıyla)",
    sigorta: "ima edilen döviz getirisinin alternatiflerle kıyası; devam, prim ödemesiz hale getirme ve erken çıkış seçenekleri",
    diger: "varlıkların niteliği, likidite ve risk",
  };

  const TASKS = {
    review: {
      title: "Portföy değerlendirmesi: ne satayım, ne alayım?", web: true,
      prompt: "Mevcut portföyümü değerlendir ve somut öneri ver:\n" +
        "1) Kısa durum tespiti (3–5 madde): dağılımın risk profilime ve yatırım ufkuma uygunluğu, yoğunlaşma, enflasyon ve kur koruması, hedeflerime göre durum.\n" +
        "2) Varlık bazında karar tablosu: | Varlık | Karar (Tut/Artır/Azalt/Sat) | Tutar (TL) | Gerekçe |\n" +
        "3) Portföyde eksik kalan alanlar için alınabilecek yeni varlıklar (somut araç/fon kodu, güncel getiriyle; kaynak ve tarih belirt).\n" +
        "4) Önerilen işlemler tablosu. Satış maliyeti yüksekse kademeli geçişi öner.",
    },
    rebuild: {
      title: "Portföyü baştan kur", web: true,
      prompt: "Bugün tüm portföyüm nakit olsaydı ve toplam tutarı (portföyümün bugünkü toplam değeri kadar) sıfırdan yatırsaydım, risk profilime, yatırım ufkuma ve hedeflerime göre nasıl bir portföy kurmalıydım?\n" +
        "1) İdeal portföy tablosu: | Varlık / araç | Tür | Pay % | Tutar (TL) | Gerekçe | — somut araç/fon kodlarıyla, güncel getirileri web'den doğrulayarak (kaynak ve tarih belirt).\n" +
        "2) Beklenen risk ve reel getiri aralığı (kötümser/baz/iyimser, kısa).\n" +
        "3) Geçiş planı: mevcut portföyümden bu ideal portföye geçmek için neler satılır/azaltılır, neler alınır. Satışın maliyetini (vergi, makas, BES/sigorta erken çıkış kayıpları) hesaba kat; maliyetliyse ilgili varlığı tutmayı veya kademeli geçişi öner.\n" +
        "4) Önerilen işlemler tablosu.",
    },
    type: (typeKey, label, held) => ({
      title: `${label} danışmanlığı`, web: true, ctx: { type: typeKey },
      prompt: held
        ? `Yalnızca portföyümdeki "${label}" varlıklarını değerlendir (veride "incelenen_turdeki_varliklar").\n` +
          `Odak: ${TYPE_FOCUS[typeKey] || TYPE_FOCUS.diger}.\n` +
          `1) Bu türün portföyümdeki payı risk profilime ve yatırım ufkuma göre uygun mu? Önerdiğin pay aralığı.\n` +
          `2) Her varlık için karar tablosu: | Varlık | Karar (Tut/Artır/Azalt/Sat) | Tutar (TL) | Gerekçe |\n` +
          `3) Bu tür içinde daha iyi alternatifler (somut kod/araç, güncel getirileri web'den; kaynak ve tarih belirt).\n` +
          `4) Önerilen işlemler tablosu (yalnızca bu türdeki varlıklar ve bu türe girecek yeni araçlar).`
        : `Portföyümde "${label}" türünde varlık yok. Bu türü portföyüme eklemeli miyim?\n` +
          `Odak: ${TYPE_FOCUS[typeKey] || TYPE_FOCUS.diger}.\n` +
          `1) Risk profilime ve yatırım ufkuma göre bu türe portföyümün yüzde kaçı ayrılabilir (veya hiç gerekmiyor mu)?\n` +
          `2) Eklenecekse hangi somut araçlarla (kod/araç, güncel getirileri web'den; kaynak ve tarih belirt).\n` +
          `3) Önerilen işlemler tablosu (yalnızca bu türdeki yeni araçlar).`,
    }),
    besAccount: (name) => ({
      title: `BES analizi: ${name}`, web: true, ctx: { type: "bes" },
      prompt: `Yalnızca "${name}" BES hesabımı fon bazında analiz et: mevcut fon ve kategori dağılımı, risk profilime/yaşıma/ufkuma uygunluğu, reel getiri beklentisi. Web'den bu fonların ve kurumun alternatif fonlarının son 1 yıl / 3 yıl getirilerini bul (TEFAS, kurum sitesi; kaynak ve tarih belirt). Serbest hesap için önerilen hedef dağılımı tablo halinde ver (fon/kategori, mevcut %, önerilen %, gerekçe) ve devlet katkısı hesabını ayrıca değerlendir.`,
    }),
    policy: (name) => ({
      title: `Sigorta değerlendirmesi: ${name}`, web: true, ctx: { type: "sigorta" },
      prompt: `"${name}" birikimli hayat sigortası poliçemi değerlendir: ima edilen yıllık döviz getirisini güncel döviz alternatifleriyle (web'den güncel oranlar; kaynak ve tarih belirt) ve döviz enflasyonuyla karşılaştır; hayat teminatı ve vergi avantajını hesaba kat. Devam etmek, prim ödemesiz hale getirmek ve erken çıkış (iştira) seçeneklerini artı/eksileriyle karşılaştır; likidite ve kur riski açısından yorumla.`,
    }),
    invest: ({ amount, cur, tl, note }) => ({
      title: `Yeni para: ${amount.toLocaleString("tr-TR")} ${cur}`, web: true,
      prompt: `Elime yatırım için ${amount.toLocaleString("tr-TR")} ${cur}${cur !== "TRY" ? ` (≈ ${Math.round(tl).toLocaleString("tr-TR")} TL, TCMB kuru)` : ""} geçti.${note ? ` Ek not: ${note}.` : ""}\n` +
        `Bu parayı portföyümde hangi varlıklara ne kadar yatırmalıyım? Satış yapmadan, mevcut dağılımdaki eksikleri risk profilime ve hedeflerime göre kapatacak şekilde öner:\n` +
        `1) Kısa durum tespiti: hangi türler eksik/fazla.\n` +
        `2) Dağıtım tablosu: | Varlık / araç | Tutar | % | Neden | — mevcut varlıklarıma ekleme ve yeni araç seçeneklerini güncel getirileriyle karşılaştır (web'den, kaynak ve tarih belirt).\n` +
        `3) Önerilen işlemler tablosu.`,
    }),
    report: (periodLabel, reportText) => ({ title: `${periodLabel} rapor yorumu`, prompt: `Aşağıdaki ${periodLabel.toLowerCase()} raporumu yorumla: öne çıkanlar, dikkat edilmesi gerekenler ve bir sonraki dönem için 2–3 somut aksiyon önerisi. Kısa tut.\n\n${reportText}` }),
  };

  /* Sohbetteki hazır kartlar. fill: kullanıcının tamamlayacağı metin (gönderilmez, kutuya yazılır). */
  const PRESETS = [
    { id: "opp", label: "Bir yatırımı değerlendir", web: true, fill: "Şu yatırımı portföyüme uygunluğu açısından değerlendir (ne kadar pay mantıklı, alternatifleri neler): " },
    { id: "compare", label: "İki yatırımı karşılaştır", web: true, fill: "Şu iki yatırımı portföyüm açısından karşılaştır: … ile …" },
    { id: "risk", label: "Portföyümün riskleri", prompt: "Portföyümün başlıca risklerini değerlendir: yoğunlaşma, piyasa, kur, enflasyon ve likidite. Her riski düşük/orta/yüksek olarak derecelendir ve azaltmak için somut öneriler ver (Önerilen işlemler tablosuyla)." },
    { id: "inflation", label: "Enflasyonu yeniyor muyum?", prompt: "Varlıklarımın hangileri enflasyonun üzerinde, hangileri altında getiri sağlıyor? Reel getiri açısından zayıf kalanlar için somut alternatifler öner." },
    { id: "fx", label: "Kur riskim", prompt: "Portföyümün TL ve döviz bazlı dağılımını kur riski açısından değerlendir. Risk profilime ve hedeflerimin para birimlerine göre döviz payı uygun mu? Somut öneri ver." },
    { id: "goals", label: "Hedeflerime ulaşır mıyım?", prompt: "Hedeflerime mevcut portföyümle ulaşabilir miyim? Her hedef için durumu değerlendir; yolunda olmayanlar için portföy dağılımında ne değiştirmeliyim?" },
    { id: "news", label: "Piyasa gündemi beni nasıl etkiler?", web: true, prompt: "Son 1–2 haftadaki önemli piyasa gelişmelerini (faiz, kur, enflasyon, altın, borsa, küresel piyasalar) web'den özetle ve portföyümü nasıl etkileyebileceğini değerlendir. Gerekirse somut öneri ver; kaynak ve tarih belirt." },
  ];

  return { run, contextMessage, buildContext, manualPrompt, systemFor, CLAUDE_WEB_URL, TASKS, PRESETS };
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
