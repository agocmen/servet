/* Deterministik finansal hesaplamalar. AI burada kullanılmaz. */
const Calc = (() => {
  const T = () => Store.ASSET_TYPES;

  /* BES hesabı fon bazında tutuluyorsa değer fonlardan hesaplanır */
  const isBes = (a) => a.type === "bes" && Array.isArray(a.funds) && a.funds.length > 0;
  /* Otomatik fiyat (js/prices.js) varsa elle girilen fiyatın önüne geçer */
  const hasPrices = () => typeof Prices !== "undefined";
  const fundLive = (f) => (hasPrices() && f.code ? Prices.fund(f.code) : null);
  const fundPrice = (f) => { const l = fundLive(f); return l ? l.price : Number(f.price) || 0; };
  const fundValue = (f) => (Number(f.units) || 0) * fundPrice(f);
  const live = (a) => (hasPrices() ? Prices.forAsset(a) : null);
  const unitPrice = (a) => { const l = live(a); return l ? l.price : Number(a.unitPrice) || 0; };
  const fundIncluded = (a, f) => f.sub !== "devlet" || a.includeState !== false;

  function bes(a) {
    let serbest = 0, devlet = 0;
    const byCategory = {};
    for (const f of a.funds || []) {
      const v = fundValue(f);
      if (f.sub === "devlet") devlet += v; else serbest += v;
      if (fundIncluded(a, f)) byCategory[f.category || "diger"] = (byCategory[f.category || "diger"] || 0) + v;
    }
    const total = serbest + (a.includeState !== false ? devlet : 0);
    return { serbest, devlet, total, byCategory };
  }

  /* Birikimli hayat sigortası: aylık prim (ay başında), vade sonunda ödenen primler + %bonus döviz cinsinden geri ödenir */
  const isPolicy = (a) => a.type === "sigorta";
  const fxRate = (cur) => Rates.rate(cur); // TCMB (bkz. js/rates.js)
  function policy(a, today = new Date()) {
    const n = Math.max(0, Math.round((Number(a.termYears) || 0) * 12));
    const P = Number(a.monthlyPremium) || 0;
    const cur = a.currency || "USD", rate = fxRate(cur);
    let paid = 0;
    if (Number(a.paidCountOverride) > 0) {
      // "X prim, şu tarih itibarıyla ödendi" → o tarihten sonra her ay bir prim eklenir
      const extra = a.paidCountDate ? Math.max(0, monthsBetween(a.paidCountDate, today)) : 0;
      paid = Math.min(n || Infinity, Math.round(Number(a.paidCountOverride)) + extra);
    } else if (a.startDate) { const m = monthsBetween(a.startDate, today); paid = m < 0 ? 0 : Math.min(n, m + 1); }
    // Poliçe yılı ve erken çıkış kesinti oranı (tablo: yıl sırasıyla %, son değer sonraki yıllar için geçerli)
    const elapsed = a.startDate ? Math.max(0, monthsBetween(a.startDate, today)) : 0;
    const policyYear = Math.floor(elapsed / 12) + 1;
    const schedule = Array.isArray(a.surrenderSchedule) ? a.surrenderSchedule.map(Number).filter((x) => isFinite(x)) : [];
    const deductionAt = (y) => (schedule.length ? schedule[Math.min(y, schedule.length) - 1] : null);
    const deductionPct = deductionAt(policyYear);
    let nextDrop = null;
    if (schedule.length && a.startDate) {
      for (let y = policyYear + 1; y <= schedule.length + 1; y++) {
        const d = deductionAt(y);
        if (d != null && d < deductionPct) { nextDrop = { date: addMonths(new Date(a.startDate), (y - 1) * 12), pct: d }; break; }
      }
    }
    const paidFx = paid * P, totalFx = n * P;
    const bonus = (Number(a.bonusPct) || 0) / 100;
    const maturityFx = totalFx * (1 + bonus);
    // Yıllık getiri (IRR): P·[(1+r)^n − 1]/r·(1+r) = vade ödemesi → ikiye bölme ile çöz
    let irr = 0;
    if (n > 0 && P > 0 && bonus !== 0) {
      const fvOf = (r) => (Math.abs(r) < 1e-12 ? P * n : P * ((Math.pow(1 + r, n) - 1) / r) * (1 + r));
      let lo = -0.05, hi = 0.05;
      for (let i = 0; i < 100; i++) { const mid = (lo + hi) / 2; if (fvOf(mid) > maturityFx) hi = mid; else lo = mid; }
      irr = Math.pow(1 + (lo + hi) / 2, 12) - 1;
    }
    // Erken çıkış değeri: elle girilen > kesinti tablosundan hesaplanan; değerleme esası kullanıcı seçimi
    const manual = Number(a.surrenderValue) > 0 ? Number(a.surrenderValue) : null;
    const computed = deductionPct != null ? paidFx * (1 - deductionPct / 100) : null;
    const surrender = manual != null ? manual : computed;
    const basis = a.valueBasis === "paid" || surrender == null ? "paid" : manual != null ? "surrender" : "schedule";
    const valueFx = basis === "paid" ? paidFx : surrender;
    return {
      n, paid, remaining: Math.max(n - paid, 0), P, cur, rate, bonus, paidFx, totalFx, maturityFx, irr, basis, surrender,
      policyYear, deductionPct, nextDrop, schedule,
      valueFx, valueTry: valueFx * rate, paidTry: paidFx * rate, maturityTry: maturityFx * rate,
      maturityDate: a.startDate ? addMonths(new Date(a.startDate), n) : null,
    };
  }

  const value = (a) => (isBes(a) ? bes(a).total
    : isPolicy(a) ? policy(a).valueTry
    : (Number(a.quantity) || 0) * unitPrice(a));
  /* BES maliyeti = ödenen katkı payı toplamı; girilmemişse değere eşit (kâr/zarar nötr).
     Sigorta maliyeti = ödenen toplam TL (girildiyse), yoksa ödenen primlerin bugünkü kur karşılığı. */
  const cost = (a) => (isBes(a) ? (Number(a.contribution) > 0 ? Number(a.contribution) : bes(a).total)
    : isPolicy(a) ? (Number(a.paidTry) > 0 ? Number(a.paidTry) : policy(a).paidTry)
    : (Number(a.quantity) || 0) * (Number(a.unitCost) || 0));

  /* Risk/enflasyon analizi için en alt seviye pozisyonlar: BES fonları ayrı ayrı sayılır */
  function exposures(assets) {
    const T = Store.ASSET_TYPES, F = Store.FUND_CATEGORIES;
    const out = [];
    for (const a of assets) {
      if (isBes(a)) {
        for (const f of a.funds) if (fundIncluded(a, f)) {
          const c = F[f.category] || F.diger;
          out.push({ value: fundValue(f), risk: c.risk, hedge: c.hedge });
        }
      } else if (isPolicy(a)) out.push({ value: value(a), risk: 1, hedge: (a.currency || "USD") !== "TRY" });
      else if (a.type === "fon" && F[a.category]) out.push({ value: value(a), risk: F[a.category].risk, hedge: F[a.category].hedge });
      else if (T[a.type]?.mode === "para") out.push({ value: value(a), risk: T[a.type].risk, hedge: !!a.currency && a.currency !== "TRY" });
      else out.push({ value: value(a), risk: T[a.type]?.risk ?? 2, hedge: !!T[a.type]?.hedge });
    }
    return out;
  }

  function summary(assets) {
    let total = 0, totalCost = 0;
    const byType = {};
    for (const a of assets) {
      const v = value(a), c = cost(a);
      total += v; totalCost += c;
      byType[a.type] = (byType[a.type] || 0) + v;
    }
    const pl = total - totalCost;
    return { total, cost: totalCost, pl, plPct: totalCost > 0 ? pl / totalCost : 0, byType };
  }

  /* Fisher denklemi: reel getiri */
  const realRate = (nominal, inflation) => (1 + nominal) / (1 + inflation) - 1;
  const monthlyRate = (annual) => Math.pow(1 + annual, 1 / 12) - 1;

  /* Gelecek değer: başlangıç + aylık düzenli katkı (ay sonu) */
  function fv(pv, pmt, rm, n) {
    if (n <= 0) return pv;
    if (Math.abs(rm) < 1e-12) return pv + pmt * n;
    const g = Math.pow(1 + rm, n);
    return pv * g + pmt * (g - 1) / rm;
  }

  /* Hedefe kaç ayda ulaşılır? Ulaşılamıyorsa Infinity */
  function monthsToTarget(pv, pmt, rm, target) {
    if (pv >= target) return 0;
    if (Math.abs(rm) < 1e-12) return pmt > 0 ? Math.ceil((target - pv) / pmt) : Infinity;
    const num = target * rm + pmt, den = pv * rm + pmt;
    if (num <= 0 || den <= 0 || num / den <= 0) return Infinity;
    const n = Math.log(num / den) / Math.log(1 + rm);
    return n > 0 && isFinite(n) ? Math.ceil(n) : Infinity;
  }

  /* Belirli sürede hedefe ulaşmak için gereken aylık katkı */
  function requiredMonthly(pv, target, rm, n) {
    if (n <= 0) return Infinity;
    const g = Math.pow(1 + rm, n);
    const gap = target - pv * g;
    if (gap <= 0) return 0;
    if (Math.abs(rm) < 1e-12) return gap / n;
    return gap * rm / (g - 1);
  }

  function monthsBetween(from, to) {
    const a = new Date(from), b = new Date(to);
    return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()) + (b.getDate() >= a.getDate() ? 0 : -1);
  }

  /* Hedef analizi — tüm tutarlar hedefin para biriminde (TRY/USD/EUR) ve bugünün parasıyla (reel).
     Döviz hedefinde: tutarlar o dövizde, enflasyon o dövizin enflasyonu (g.fxInflation, varsayılan %2,5),
     getiri o dövizdeki beklenen getiri; "tüm portföy" seçiliyse portföy TCMB kuruyla çevrilir. */
  function goal(g, portfolioTotal, inflationPct) {
    const cur = g.currency || "TRY";
    const rate = cur === "TRY" ? 1 : Rates.rate(cur);
    const infl = (cur === "TRY" ? Number(inflationPct) || 0 : g.fxInflation != null && g.fxInflation !== "" ? Number(g.fxInflation) : 2.5) / 100;
    const nominal = (Number(g.expectedReturn) || 0) / 100;
    const real = realRate(nominal, infl);
    const rm = monthlyRate(real);
    const target = g.kind === "savings"
      ? Number(g.target) || 0
      : (Number(g.annualExpense) || 0) / ((Number(g.swr) || 4) / 100);
    const current = g.useWholePortfolio ? (rate > 0 ? portfolioTotal / rate : 0) : Number(g.currentAmount) || 0;
    const monthly = Number(g.monthly) || 0;
    const months = monthsToTarget(current, monthly, rm, target);
    const out = {
      cur, rate, infl, noRate: cur !== "TRY" && !(rate > 0),
      target, current, monthly, real, progress: target > 0 ? Math.min(current / target, 1) : 0,
      monthsToTarget: months,
      reachDate: isFinite(months) ? addMonths(new Date(), months) : null,
    };
    if (g.targetDate) {
      const n = Math.max(monthsBetween(new Date(), g.targetDate), 0);
      out.monthsLeft = n;
      out.requiredMonthly = requiredMonthly(current, target, rm, n);
      out.projectedAtDate = fv(current, monthly, rm, n);
      out.nominalTargetAtDate = target * Math.pow(1 + infl, n / 12);
      out.onTrack = out.projectedAtDate >= target;
    }
    return out;
  }

  function addMonths(d, m) { const x = new Date(d); x.setMonth(x.getMonth() + m); return x; }

  /* Kural tabanlı portföy sağlık kontrolü */
  const RISK_LIMITS = { muhafazakar: 0.15, dengeli: 0.40, agresif: 0.70 };

  function healthFlags(assets, s, settings) {
    const flags = [];
    if (!assets.length || s.total <= 0) return [{ level: "warn", text: "Henüz varlık eklenmedi." }];
    const w = (type) => (s.byType[type] || 0) / s.total;
    const types = T();

    const largest = assets.reduce((m, a) => (value(a) > value(m) ? a : m), assets[0]);
    const lw = value(largest) / s.total;
    if (lw > 0.5) flags.push({ level: "crit", text: `Tek varlıkta yüksek yoğunlaşma: “${largest.name}” portföyün %${pct0(lw)}'i.` });
    else if (lw > 0.35) flags.push({ level: "warn", text: `“${largest.name}” portföyün %${pct0(lw)}'i; tek varlık yoğunlaşmasına dikkat.` });

    const typeCount = Object.values(s.byType).filter((v) => v > 0).length;
    if (typeCount < 3) flags.push({ level: "warn", text: `Yalnızca ${typeCount} varlık sınıfı var; çeşitlendirme düşük.` });

    const exp = exposures(assets);
    const highRisk = exp.filter((e) => e.risk >= 3).reduce((t, e) => t + e.value, 0) / s.total;
    const limit = RISK_LIMITS[settings.riskProfile] ?? 0.4;
    if (highRisk > limit) flags.push({ level: highRisk > limit * 1.5 ? "crit" : "warn", text: `Yüksek riskli varlık payı %${pct0(highRisk)}; risk profiliniz için önerilen üst sınır ~%${pct0(limit)}.` });
    else flags.push({ level: "ok", text: `Yüksek riskli varlık payı %${pct0(highRisk)}, risk profilinizle uyumlu.` });

    const hedge = exp.filter((e) => e.hedge).reduce((t, e) => t + e.value, 0) / s.total;
    if (settings.inflation >= 15 && hedge < 0.3) flags.push({ level: "warn", text: `Enflasyona karşı korumalı varlık (altın, döviz, hisse, gayrimenkul vb.) payı %${pct0(hedge)}; reel değer kaybı riski.` });

    // BES: uzun vadeli birikimin büyük kısmı düşük getirili fonlarda mı?
    for (const a of assets.filter(isBes)) {
      const b = bes(a);
      if (b.total <= 0) continue;
      const low = a.funds.filter((f) => fundIncluded(a, f) && (Store.FUND_CATEGORIES[f.category] || {}).risk === 1)
        .reduce((t, f) => t + fundValue(f), 0) / b.total;
      if (low > 0.7 && (Number(settings.horizon) || 10) >= 5) {
        flags.push({ level: "warn", text: `“${a.name}” BES hesabının %${pct0(low)}'i başlangıç/para piyasası/borçlanma fonlarında; uzun vadede enflasyonun altında kalma riski.` });
      }
    }

    const tlCash = assets.filter((a) => a.type === "nakit" && (a.currency || "TRY") === "TRY").reduce((t, a) => t + value(a), 0) / s.total;
    if (tlCash > 0.15 && settings.inflation > 5) flags.push({ level: "warn", text: `Getirisiz TL nakit payı %${pct0(tlCash)}; %${settings.inflation} enflasyonda reel olarak eriyor.` });

    // Sigorta poliçeleri
    const policies = assets.filter(isPolicy);
    const fxCash = assets.filter((a) => T()[a.type]?.mode === "para" && ["USD", "EUR"].includes(a.currency));
    const noRate = [...new Set([...policies.map((a) => a.currency || "USD"), ...fxCash.map((a) => a.currency)]).values()].filter((c) => c !== "TRY" && !fxRate(c));
    if (noRate.length) flags.push({ level: "crit", text: `${noRate.join(", ")}/TL kuru TCMB'den alınamadı; döviz bazlı poliçeler ve döviz nakitler son bilinen kurla (yoksa 0) görünüyor. İnternet bağlantısını kontrol edip sayfayı yenileyin.` });
    for (const a of policies) {
      const p = policy(a);
      if (p.basis === "paid" && p.surrender == null) flags.push({ level: "warn", text: `“${a.name}” değeri ödenen primlere göre hesaplanıyor; erken çıkış kesinti tablosunu veya iştira değerini girin.` });
      else if (p.basis === "paid" && p.surrender < p.paidFx) flags.push({ level: "warn", text: `“${a.name}” portföyde ödenen primlerle gösteriliyor; bugün çıkılırsa %${p.deductionPct ?? "?"} kesintiyle ${Math.round(p.surrender * (p.rate || 0)).toLocaleString("tr-TR")} TL alınır.` });
    }

    // Fiyat güncelliği: otomatik fiyatlı varlıklarda fiyat tarihi, elle fiyatlılarda son düzenleme
    const daysOld = (d) => (d ? (Date.now() - new Date(d).getTime()) / 864e5 : Infinity);
    const noSource = [], oldAuto = [], oldManual = [];
    for (const a of assets) {
      if (isPolicy(a) || T()[a.type]?.mode === "para") continue; // nakit/döviz: kur TCMB'den (ayrı uyarı)
      if (isBes(a)) {
        const missing = a.funds.filter((f) => !fundLive(f));
        if (hasPrices() && Prices.loaded("funds") && missing.length) noSource.push(`${a.name} (${missing.map((f) => f.code || "kodsuz").join(", ")})`);
        else if (a.funds.some((f) => daysOld(fundLive(f)?.date) > 5)) oldAuto.push(a.name);
        continue;
      }
      const l = live(a);
      if (l) { if (daysOld(l.date) > 5) oldAuto.push(a.name); }
      else if (hasPrices() && Prices.expectsLive(a)) noSource.push(a.name);
      else if (daysOld(a.updatedAt) > 30) oldManual.push(a.name);
    }
    if (noSource.length) flags.push({ level: "warn", text: `Otomatik fiyat bulunamadı, elle girilen fiyat kullanılıyor: ${noSource.join("; ")}. Fon/hisse kodunu kontrol edin.` });
    if (oldAuto.length) flags.push({ level: "warn", text: `Otomatik fiyatı 5 günden eski: ${oldAuto.join(", ")} (kaynak güncellenmemiş olabilir).` });
    if (oldManual.length) flags.push({ level: "warn", text: `${oldManual.length} varlığın elle girilen fiyatı 30 günden uzun süredir güncellenmedi.` });

    return flags;
  }

  /* Dönemsel performans: bugün ile N gün önceki (veya ilk) anlık görüntü arasındaki fark.
     ccy ≠ TRY ise her iki uç kendi tarihindeki TCMB kuruyla çevrilir (döviz bazlı getiri); tutarlar o para biriminde döner.
     Reel getiri yalnızca TL'de (TL enflasyonuyla) hesaplanır. */
  function period(snapshots, days, current, inflationPct, ccy = "TRY") {
    if (!snapshots.length) return null;
    const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - days);
    const cut = cutoff.toLocaleDateString("sv-SE");
    const past = [...snapshots].reverse().find((s) => s.date <= cut) || snapshots[0];
    const elapsedDays = Math.max((Date.now() - new Date(past.date).getTime()) / 864e5, 0);
    const rNow = ccy === "TRY" ? 1 : Rates.rate(ccy), rPast = ccy === "TRY" ? 1 : Rates.rateOn(ccy, past.date, past.fx);
    if (!(rNow > 0) || !(rPast > 0)) ccy = "TRY";
    const kNow = ccy === "TRY" ? 1 : rNow, kPast = ccy === "TRY" ? 1 : rPast;
    const nowTotal = current.total / kNow, pastTotal = past.total / kPast;
    const change = nowTotal - pastTotal;
    const nominal = pastTotal > 0 ? change / pastTotal : 0;
    const inflFactor = Math.pow(1 + (Number(inflationPct) || 0) / 100, elapsedDays / 365);
    const real = ccy === "TRY" ? (1 + nominal) / inflFactor - 1 : null;
    // Yatırılan sermaye değişimini (maliyet artışı) piyasa etkisinden ayır
    const costChange = current.cost / kNow - (past.cost || 0) / kPast;
    const market = change - costChange;
    return { from: past.date, elapsedDays: Math.round(elapsedDays), ccy, change, nominal, real, costChange, market, past };
  }

  const pct0 = (x) => Math.round(x * 100);

  return { value, cost, live, unitPrice, fundLive, fundPrice, isPolicy, policy, fxRate, isBes, bes, fundValue, fundIncluded, exposures, summary, realRate, monthlyRate, fv, monthsToTarget, requiredMonthly, goal, healthFlags, period };
})();

/* Biçimlendirme yardımcıları */
const Fmt = (() => {
  const fmts = {};
  const money = (cur, d) => (fmts[cur + d] = fmts[cur + d] ||
    new Intl.NumberFormat("tr-TR", { style: "currency", currency: cur, minimumFractionDigits: d, maximumFractionDigits: d }));
  const num = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 6 });
  const compact = new Intl.NumberFormat("tr-TR", { notation: "compact", maximumFractionDigits: 1 });
  const SYMBOL = { TRY: "₺", USD: "$", EUR: "€" };
  // Gizlilik modu: tutarlar ekranda maskelenir (yüzdeler görünür kalır). Cihaz başına hatırlanır.
  let masked = false, ccy = "TRY";
  try { masked = localStorage.getItem("pawm.mask") === "1"; ccy = localStorage.getItem("pawm.ccy") || "TRY"; } catch (_) {}
  /* Gösterim para birimi: kur yoksa TL'ye düşer. Tüm tutarlar uygulamada TL tutulur, yalnızca gösterimde çevrilir. */
  const active = () => (ccy !== "TRY" && typeof Rates !== "undefined" && Rates.rate(ccy) > 0 ? ccy : "TRY");
  const conv = (v) => { const c = active(); return c === "TRY" ? v : v / Rates.rate(c); };
  const mask = () => `${SYMBOL[active()]} ••••`;
  return {
    get masked() { return masked; },
    setMasked(v) { masked = !!v; try { localStorage.setItem("pawm.mask", masked ? "1" : "0"); } catch (_) {} },
    get ccy() { return active(); },
    get chosenCcy() { return ccy; },
    setCcy(c) { ccy = SYMBOL[c] ? c : "TRY"; try { localStorage.setItem("pawm.ccy", ccy); } catch (_) {} },
    symbol: (c) => SYMBOL[c || active()],
    /* Panoya giden metinler maskelenmemeli */
    unmasked(fn) { const prev = masked; masked = false; try { return fn(); } finally { masked = prev; } },
    /* AI'a giden metinler: maskesiz ve TL */
    plain(fn) { const pm = masked, pc = ccy; masked = false; ccy = "TRY"; try { return fn(); } finally { masked = pm; ccy = pc; } },
    /* TL tutarı seçili para biriminde göster */
    tl: (v) => (masked ? mask() : isFinite(v) ? money(active(), 0).format(conv(v)) : "—"),
    tl2: (v) => (masked ? mask() : isFinite(v) ? money(active(), 2).format(conv(v)) : "—"),
    /* Belirli bir para birimindeki tutarı (çevirmeden) göster — ör. USD hedefi */
    inCcy: (v, cur = "TRY") => (masked ? `${SYMBOL[cur] || cur} ••••` : isFinite(v) ? money(SYMBOL[cur] ? cur : "TRY", 0).format(v) : "—"),
    /* Zaten seçili para birimine çevrilmiş tutarı biçimlendir (grafikler) */
    money: (v) => (masked ? mask() : isFinite(v) ? money(active(), 0).format(v) : "—"),
    /* Her zaman TL (girdi alanları, kur gösterimi) */
    tlOnly: (v, d = 2) => (isFinite(v) ? money("TRY", d).format(v) : "—"),
    num: (v) => (masked ? "•••" : num.format(v || 0)),
    compact: (v) => (masked ? "•••" : compact.format(v || 0)),
    pct: (v, d = 1) => (isFinite(v) ? (v >= 0 ? "+" : "") + "%" + (v * 100).toFixed(d).replace(".", ",") : "—").replace("+%-", "-%").replace("%-", "-%"),
    pctPlain: (v, d = 1) => "%" + (v * 100).toFixed(d).replace(".", ","),
    date: (d) => new Date(d).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" }),
    months: (m) => {
      if (!isFinite(m)) return "Ulaşılamıyor";
      if (m === 0) return "Ulaşıldı";
      const y = Math.floor(m / 12), r = m % 12;
      return [y ? `${y} yıl` : "", r ? `${r} ay` : ""].filter(Boolean).join(" ");
    },
    cls: (v) => (v > 0 ? "pos" : v < 0 ? "neg" : ""),
  };
})();
