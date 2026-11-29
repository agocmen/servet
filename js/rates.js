/* Döviz kurları — kaynak yalnızca TCMB.
   TCMB tarayıcıdan doğrudan okunamadığı için (CORS yok) GitHub Actions her iş günü today.xml'i çekip
   sitede data/kurlar.json (+ data/kur-gecmisi.json) olarak yayınlar; uygulama bunu kendi adresinden okur.
   Son alınan kurlar cihazda önbelleğe alınır (çevrimdışı çalışma için). Değerleme: TCMB döviz alış kuru. */
const Rates = (() => {
  const KEY = "pawm.fx.cache";
  const KEY_HIST = "pawm.fx.history";
  const CURS = ["USD", "EUR"];
  let cache = read(KEY);     // {kaynak, tarih, USD:{alis,satis}, EUR:{...}, fetchedAt}
  let history = read(KEY_HIST) || {}; // {"YYYY-MM-DD": {USD, EUR}}
  let lastError = null;
  const listeners = [];

  function read(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } }
  function write(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }

  async function getJSON(path) {
    const res = await fetch(`${path}?t=${Math.floor(Date.now() / 600000)}`, { cache: "no-cache" }); // 10 dk'lık önbellek kırma
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return res.json();
  }

  async function refresh() {
    try {
      const k = await getJSON("data/kurlar.json");
      if (!(k && k.USD && k.USD.alis > 0 && k.EUR && k.EUR.alis > 0)) throw new Error("Kur dosyası geçersiz");
      const changed = !cache || cache.tarih !== k.tarih || cache.USD?.alis !== k.USD.alis || cache.EUR?.alis !== k.EUR.alis;
      cache = { ...k, fetchedAt: new Date().toISOString() };
      write(KEY, cache);
      try { history = { ...history, ...(await getJSON("data/kur-gecmisi.json")) }; write(KEY_HIST, history); } catch (_) {}
      lastError = null;
      if (changed) listeners.forEach((fn) => fn(cache));
    } catch (e) {
      lastError = e.message;
      console.warn("Kurlar alınamadı:", e.message);
    }
    return cache;
  }

  /* Güncel kur (1 birim döviz = x TL). TCMB verisi yoksa eski sürümlerden kalan elle girilmiş kur (varsa) kullanılır. */
  function rate(cur) {
    if (!cur || cur === "TRY") return 1;
    const r = cache && cache[cur] && Number(cache[cur].alis);
    if (r > 0) return r;
    const legacy = typeof Store !== "undefined" && Store.data && Store.data.settings && Store.data.settings.fx && Number(Store.data.settings.fx[cur]);
    return legacy > 0 ? legacy : 0;
  }

  /* Belirli bir tarihteki kur: anlık görüntüdeki kur > TCMB geçmişinde o tarih veya öncesi > güncel kur */
  function rateOn(cur, date, snapshotFx) {
    if (!cur || cur === "TRY") return 1;
    if (snapshotFx && Number(snapshotFx[cur]) > 0) return Number(snapshotFx[cur]);
    const days = Object.keys(history).filter((d) => d <= date).sort();
    const h = days.length ? history[days[days.length - 1]] : null;
    return h && Number(h[cur]) > 0 ? Number(h[cur]) : rate(cur);
  }

  const current = () => Object.fromEntries(CURS.map((c) => [c, rate(c)]));

  return {
    refresh, rate, rateOn, current, CURS,
    get info() { return cache; }, get error() { return lastError; },
    onChange: (fn) => listeners.push(fn),
  };
})();
