/* Kalıcı veri katmanı: tarayıcının localStorage alanı. Sunucu yok.
   İleride IndexedDB / senkronizasyon / şifreleme eklemek için tek değişecek dosya burasıdır. */
const Store = (() => {
  const KEY = "pawm.data.v1";
  const KEY_API = "pawm.apikey";
  const SCHEMA_VERSION = 1;

  const ASSET_TYPES = {
    // "para" modu: currency (TRY|USD|EUR), quantity = o para birimindeki tutar, unitCost = ortalama alış kuru (TL),
    // unitPrice = son bilinen kur (TCMB otomatik). TRY'de kur 1. currency "XXX" → kur elle (unitPrice).
    nakit:       { label: "Nakit (TL)",       mode: "para",  risk: 1, hedge: false },
    mevduat:     { label: "Banka / Mevduat",  mode: "tutar", risk: 1, hedge: false },
    fon:         { label: "Yatırım Fonu",     mode: "adet",  risk: 2, hedge: false },
    hisse:       { label: "Hisse Senedi",     mode: "adet",  risk: 3, hedge: true  },
    bes:         { label: "BES / OKS",        mode: "bes",   risk: 2, hedge: false },
    altin:       { label: "Altın",            mode: "adet",  risk: 2, hedge: true  },
    doviz:       { label: "Döviz",            mode: "para",  risk: 2, hedge: true  },
    kripto:      { label: "Kripto",           mode: "adet",  risk: 4, hedge: true  },
    gayrimenkul: { label: "Gayrimenkul",      mode: "tutar", risk: 2, hedge: true  },
    sigorta:     { label: "Birikimli Hayat Sigortası", mode: "sigorta", risk: 1, hedge: true },
    diger:       { label: "Diğer",            mode: "tutar", risk: 2, hedge: false },
  };

  /* BES fon kategorileri: risk (1–4, varlık türleriyle aynı ölçek) ve enflasyon koruması */
  const FUND_CATEGORIES = {
    baslangic:  { label: "Başlangıç (OKS)",           risk: 1, hedge: false },
    para:       { label: "Para piyasası",             risk: 1, hedge: false },
    borclanma:  { label: "Borçlanma araçları",        risk: 1, hedge: false },
    katki:      { label: "Katkı (devlet katkısı) fonu", risk: 1, hedge: false },
    katilim:    { label: "Katılım",                   risk: 2, hedge: false },
    karma:      { label: "Karma / Dengeli",           risk: 2, hedge: false },
    fonsepeti:  { label: "Fon sepeti",                risk: 2, hedge: false },
    kiymetli:   { label: "Altın / Kıymetli maden",    risk: 2, hedge: true  },
    yabanci:    { label: "Yabancı / Döviz bazlı",     risk: 2, hedge: true  },
    degisken:   { label: "Değişken / Agresif",        risk: 3, hedge: true  },
    hisse:      { label: "Hisse senedi",              risk: 3, hedge: true  },
    endeks:     { label: "Endeks",                    risk: 3, hedge: true  },
    diger:      { label: "Diğer",                     risk: 2, hedge: false },
  };
  const BES_SUBACCOUNTS = { serbest: "Serbest hesap", devlet: "Devlet katkısı" };
  const BES_CONTRACTS = { bireysel: "Bireysel", otomatik: "Otomatik Katılım (OKS)", grup: "Grup / İşveren" };

  const defaults = () => ({
    version: SCHEMA_VERSION,
    settings: {
      inflation: 30, riskProfile: "dengeli", monthlySaving: 0,
      age: null, horizon: 10, model: "claude-opus-5-5", anonymize: false,
      fx: { USD: 0, EUR: 0 }, // güncel kurlar (TL), elle girilir — döviz bazlı poliçeler kullanır
    },
    assets: [],     // {id,name,type,quantity,unitCost,unitPrice,note,createdAt,updatedAt}
                    // BES: {type:'bes', institution, contract, startDate, contribution, includeState,
                    //       funds:[{id, code, name, sub:'serbest'|'devlet', category, units, price}]}
                    // Sigorta: {type:'sigorta', insurer, startDate, termYears, currency:'USD'|'EUR'|'TRY',
                    //       monthlyPremium, bonusPct, paidCountOverride, surrenderValue, surrenderDate, paidTry}
    goals: [],      // {id,name,kind,target,annualExpense,swr,targetDate,useWholePortfolio,currentAmount,monthly,expectedReturn}
    snapshots: [],  // {date:'YYYY-MM-DD', total, cost, byType:{}}
    aiNotes: [],    // {id,date,kind,title,content}
  });

  let data = null;

  /* Nakit/döviz para birimli kayda (2026-12): eski TL tutarlı nakit → TRY; eski adetli döviz → addan USD/EUR çıkarılır
     (adet = döviz tutarı, ortalama alış fiyatı = ortalama kur olduğundan değerler aynen kalır). Bulunamazsa kur elle ("XXX"). */
  function migrateCash(a) {
    if (!a || !["nakit", "doviz"].includes(a.type)) return a;
    // Nakit yalnızca TL; yabancı para Döviz türündedir
    if (a.type === "nakit" && a.currency && a.currency !== "TRY") return { ...a, type: "doviz" };
    if (a.currency) return a;
    if (a.type === "nakit") {
      const v = (Number(a.quantity) || 0) * (Number(a.unitPrice) || 0);
      return { ...a, currency: "TRY", quantity: v, unitPrice: 1, unitCost: 1 };
    }
    const s = `${a.code || ""} ${a.name || ""}`.toLocaleUpperCase("tr");
    const cur = /EUR|AVRO|€/.test(s) ? "EUR" : /USD|DOLAR|\$/.test(s) ? "USD" : "XXX";
    return { ...a, currency: cur, ...(cur === "XXX" ? { manualPrice: true } : {}) };
  }

  function migrate(d) {
    const base = defaults();
    // Harcama takibi kapsam dışı (2026-12): eski kayıtlardaki aylık harcama alanı atılır.
    const { monthlyExpense: _drop, ...settings } = d.settings || {};
    return {
      ...base, ...d,
      version: SCHEMA_VERSION,
      settings: { ...base.settings, ...settings, fx: { ...base.settings.fx, ...(settings.fx || {}) } },
      assets: Array.isArray(d.assets) ? d.assets.map(migrateCash) : [],
      goals: Array.isArray(d.goals) ? d.goals : [],
      snapshots: Array.isArray(d.snapshots) ? d.snapshots : [],
      aiNotes: Array.isArray(d.aiNotes) ? d.aiNotes : [],
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      data = raw ? migrate(JSON.parse(raw)) : defaults();
    } catch (e) {
      console.error("Veri okunamadı", e);
      data = defaults();
    }
    // Tarayıcıdan verinin otomatik temizlenmemesini iste.
    try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (_) {}
    return data;
  }

  const listeners = [];
  const onChange = (fn) => listeners.push(fn);

  function writeLocal() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); }
    catch (e) { alert("Veri kaydedilemedi: " + e.message); }
  }

  /* Her kullanıcı değişikliğinde çağrılır: yerel kopyaya yazar ve dinleyicilere (Drive senkronu) haber verir. */
  function save() {
    writeLocal();
    listeners.forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });
  }

  /* Uzak kaynaktan (Drive) gelen veriyi yükle — senkron tetiklemez. */
  function setData(d) { data = migrate(d); writeLocal(); }

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const today = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD (yerel saat)

  function upsert(list, item) {
    const arr = data[list];
    const now = new Date().toISOString();
    if (item.id) {
      const i = arr.findIndex((x) => x.id === item.id);
      if (i >= 0) { arr[i] = { ...arr[i], ...item, updatedAt: now }; save(); return arr[i]; }
    }
    const created = { ...item, id: uid(), createdAt: now, updatedAt: now };
    arr.push(created); save(); return created;
  }

  function remove(list, id) {
    data[list] = data[list].filter((x) => x.id !== id);
    save();
  }

  /* Günlük anlık görüntü: tarihsel performans için her gün tek kayıt (son değer geçerli). */
  function snapshot(summary) {
    const date = today();
    const entry = { date, total: summary.total, cost: summary.cost, byType: summary.byType };
    if (typeof Rates !== "undefined" && Rates.rate("USD") > 0) entry.fx = Rates.current(); // o günün TCMB kurları
    const i = data.snapshots.findIndex((s) => s.date === date);
    if (summary.total === 0 && i < 0 && data.snapshots.length === 0) return;
    if (i >= 0 && JSON.stringify(data.snapshots[i]) === JSON.stringify(entry)) return; // değişiklik yok
    if (i >= 0) data.snapshots[i] = entry; else data.snapshots.push(entry);
    data.snapshots.sort((a, b) => a.date.localeCompare(b.date));
    save();
  }

  function addAiNote(note) {
    data.aiNotes.unshift({ id: uid(), date: new Date().toISOString(), ...note });
    data.aiNotes = data.aiNotes.slice(0, 50);
    save();
  }

  const exportObject = () => JSON.parse(JSON.stringify(data));

  function exportJSON() {
    return JSON.stringify({ ...data, exportedAt: new Date().toISOString() }, null, 2);
  }

  function importJSON(text) { // tüm veriyi değiştirir
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.assets)) throw new Error("Geçersiz yedek dosyası");
    data = migrate(parsed);
    save();
  }

  /* Dosyadan varlık ekler; mevcut verileri silmez.
     Aynı ad+tür (veya id) varsa: overwrite=false → "duplicates" listesinde döner; overwrite=true → dosyadaki değerlerle günceller (id korunur).
     Bu sürümün tanımadığı türler "unsupported" olarak döner (genellikle sayfa eski sürümle önbellekte kalmıştır). */
  function mergeAssets(text, { overwrite = false } = {}) {
    const parsed = JSON.parse(text);
    const incoming = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.assets) ? parsed.assets : null;
    if (!incoming) throw new Error("Dosyada varlık listesi bulunamadı");
    const key = (a) => `${a.type}|${String(a.name || "").trim().toLocaleLowerCase("tr")}`;
    const now = new Date().toISOString();
    const added = [], updated = [], duplicates = [], unsupported = [];
    for (const a of incoming.map(migrateCash)) {
      if (!a || !a.name) continue;
      if (!a.type || !ASSET_TYPES[a.type]) { unsupported.push(`${a.name} (${a.type || "tür yok"})`); continue; }
      const i = data.assets.findIndex((x) => (a.id && x.id === a.id) || key(x) === key(a));
      const withFundIds = (item) => (Array.isArray(item.funds) ? { ...item, funds: item.funds.map((f) => ({ ...f, id: f.id || uid() })) } : item);
      if (i >= 0) {
        if (!overwrite) { duplicates.push(a.name); continue; }
        data.assets[i] = withFundIds({ ...a, id: data.assets[i].id, createdAt: data.assets[i].createdAt, updatedAt: now });
        updated.push(a.name); continue;
      }
      data.assets.push(withFundIds({ ...a, id: a.id || uid(), createdAt: a.createdAt || now, updatedAt: now }));
      added.push(a.name);
    }
    if (added.length || updated.length) save();
    return { added, updated, duplicates, unsupported };
  }

  function reset() { data = defaults(); save(); }

  // API anahtarı veri dosyasından ayrı tutulur ve yedeğe girmez.
  function getApiKey() {
    try { return sessionStorage.getItem(KEY_API) || localStorage.getItem(KEY_API) || ""; } catch (_) { return ""; }
  }
  function setApiKey(key, remember) {
    try {
      sessionStorage.removeItem(KEY_API); localStorage.removeItem(KEY_API);
      if (key) (remember ? localStorage : sessionStorage).setItem(KEY_API, key);
    } catch (_) {}
  }
  function isKeyRemembered() { try { return !!localStorage.getItem(KEY_API); } catch (_) { return false; } }

  return {
    ASSET_TYPES, FUND_CATEGORIES, BES_SUBACCOUNTS, BES_CONTRACTS, load, save, setData, onChange, migrate, get data() { return data; }, upsert, remove, snapshot, addAiNote,
    exportJSON, exportObject, importJSON, mergeAssets, reset, getApiKey, setApiKey, isKeyRemembered, today, uid,
  };
})();
