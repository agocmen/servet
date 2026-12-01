/* Otomatik fiyatlar (gayriresmî ücretsiz kaynaklar; her biri için cihazda son bilinen fiyat saklanır).
   - Yatırım + BES fonları: tefas-fon-api (TEFAS verisi, GitHub Pages, CORS açık) — hafta içi günde 2 kez
   - Altın / gümüş:        Truncgil Finans (CORS açık) — alış fiyatı
   - BIST hisseleri:       data/hisse-fiyatlari.json (GitHub Actions her akşam Yahoo Finance'ten BIST100 kapanışlarını yazar)
   Fiyatlar Drive'daki veriye YAZILMAZ (cihazlar arası çakışma olmasın); yalnızca cihazda önbellekte tutulur ve
   hesaplamada varlığın elle girilmiş fiyatının önüne geçer. Varlıkta "manualPrice" işaretliyse elle fiyat kullanılır. */
const Prices = (() => {
  const KEY = "pawm.prices.v1";
  const SOURCES = {
    funds: { url: "https://ofzorbaci.github.io/tefas-fon-api/funds/latest.json", label: "TEFAS" },
    gold: { url: "https://finans.truncgil.com/v4/today.json", label: "Truncgil" },
    stocks: { url: "data/hisse-fiyatlari.json", label: "BIST (Yahoo)" },
  };
  const MAX_AGE_MS = 2 * 3600 * 1000; // en fazla 2 saatte bir yeniden çek
  const GOLD_TYPES = {
    GRA: "Gram altın (24 ayar)", HAS: "Gram has altın", YIA: "22 ayar bilezik (gram)", "18AYARALTIN": "18 ayar (gram)", "14AYARALTIN": "14 ayar (gram)",
    CEYREKALTIN: "Çeyrek altın", YARIMALTIN: "Yarım altın", TAMALTIN: "Tam altın", CUMHURIYETALTINI: "Cumhuriyet altını", ATAALTIN: "Ata altın",
    RESATALTIN: "Reşat altın", HAMITALTIN: "Hamit altın", IKIBUCUKALTIN: "İkibuçuk altın", BESLIALTIN: "Beşli altın", GREMSEALTIN: "Gremse altın",
    GUMUS: "Gram gümüş",
  };

  let cache = read() || { funds: {}, gold: {}, stocks: {}, at: {} };
  const errors = {};
  const listeners = [];
  let inflight = null;

  function read() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (_) { return null; } }
  function write() { try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (e) { console.warn("Fiyat önbelleği yazılamadı", e); } }

  async function getJSON(url) {
    const res = await fetch(`${url}?t=${Math.floor(Date.now() / 600000)}`, { cache: "no-cache" }); // 10 dk'lık önbellek kırma
    if (!res.ok) throw new Error(`${res.status}`);
    return res.json();
  }

  const loaders = {
    async funds() {
      const j = await getJSON(SOURCES.funds.url);
      if (!j || !Array.isArray(j.funds) || !j.funds.length) throw new Error("fon listesi boş");
      const out = {};
      for (const f of j.funds) if (f && f.code && f.price > 0) out[f.code] = { p: f.price, d: f.date, r: f.returns || null, k: f.kind };
      return out;
    },
    async gold() {
      const j = await getJSON(SOURCES.gold.url);
      const d = String(j.Update_Date || "").slice(0, 10);
      const out = {};
      for (const k of Object.keys(GOLD_TYPES)) {
        const v = j[k] && (Number(j[k].Buying) || Number(j[k].Selling));
        if (v > 0) out[k] = { p: v, d };
      }
      if (!Object.keys(out).length) throw new Error("altın fiyatı yok");
      return out;
    },
    async stocks() {
      const j = await getJSON(SOURCES.stocks.url);
      const out = {};
      for (const [code, v] of Object.entries((j && j.hisseler) || {})) if (v && v.fiyat > 0) out[code] = { p: v.fiyat, d: v.tarih };
      return out;
    },
  };

  /* Eski olan kaynakları paralel çeker; biri başarısız olursa diğerleri ve önbellek kullanılmaya devam eder */
  function refresh({ force = false } = {}) {
    if (inflight) return inflight;
    inflight = (async () => {
      let changed = false;
      await Promise.all(Object.keys(loaders).map(async (k) => {
        if (!force && cache.at[k] && Date.now() - new Date(cache.at[k]).getTime() < MAX_AGE_MS) return;
        try {
          const data = await loaders[k]();
          if (JSON.stringify(data) !== JSON.stringify(cache[k])) changed = true;
          cache[k] = data; cache.at[k] = new Date().toISOString(); delete errors[k];
        } catch (e) { errors[k] = e.message || String(e); console.warn(`${k} fiyatları alınamadı:`, errors[k]); }
      }));
      write();
      if (changed) listeners.forEach((fn) => fn());
      return changed;
    })().finally(() => { inflight = null; });
    return inflight;
  }

  /* Ad içinden kod çıkar: "SAS · Ak Portföy…" → SAS, "THYAO" → THYAO */
  function codeFromName(name, min = 3, max = 6) {
    const m = String(name || "").trim().toLocaleUpperCase("tr").match(new RegExp(`^([A-Z0-9]{${min},${max}})(?=$|[\\s·\\-–—:|/,(])`));
    return m ? m[1] : null;
  }

  const wrap = (src, code, v) => (v ? { price: v.p, date: v.d, source: SOURCES[src].label, code, returns: v.r || null } : null);
  const fund = (code) => (code ? wrap("funds", code, cache.funds[String(code).toUpperCase()]) : null);
  const gold = (key) => wrap("gold", key, cache.gold[key || "GRA"]);
  const stock = (code) => (code ? wrap("stocks", code, cache.stocks[String(code).toUpperCase()]) : null);

  /* Varlığın otomatik fiyatı (yoksa null). Kod alanı yoksa addan çıkarılır. */
  function forAsset(a) {
    if (!a || a.manualPrice) return null;
    if (a.type === "fon") return fund(a.code || codeFromName(a.name, 3, 3));
    if (a.type === "hisse") return stock(a.code || codeFromName(a.name, 3, 6));
    if (a.type === "altin") return gold(a.goldType || "GRA");
    if (isCash(a)) return cashRate(a.currency);
    return null;
  }
  /* Nakit / döviz: TL'de kur 1, USD/EUR'da TCMB döviz alış kuru (js/rates.js) */
  const isCash = (a) => Store.ASSET_TYPES[a.type]?.mode === "para";
  function cashRate(cur) {
    if (cur === "TRY") return { price: 1, date: new Date().toISOString().slice(0, 10), source: "TL", code: "TRY" };
    if (typeof Rates === "undefined" || !Rates.CURS.includes(cur)) return null;
    const r = Rates.rate(cur);
    return r > 0 ? { price: r, date: Rates.info?.tarih || null, source: "TCMB", code: cur } : null;
  }
  /* Otomatik fiyat beklenen varlık mı ve ilgili kaynak en az bir kez yüklendi mi? */
  const KIND_OF = { fon: "funds", hisse: "stocks", altin: "gold" };
  const loaded = (kind) => !!(cache.at && cache.at[kind] && Object.keys(cache[kind] || {}).length);
  const expectsLive = (a) => !!a && !a.manualPrice && !!KIND_OF[a.type] && loaded(KIND_OF[a.type]);

  return {
    refresh, fund, gold, stock, forAsset, expectsLive, loaded, codeFromName, GOLD_TYPES, SOURCES,
    get errors() { return { ...errors }; }, get fetchedAt() { return { ...cache.at }; },
    onChange: (fn) => listeners.push(fn),
  };
})();
