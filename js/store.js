/* Kalıcı veri katmanı: tarayıcının localStorage alanı. Sunucu yok.
   İleride IndexedDB / senkronizasyon / şifreleme eklemek için tek değişecek dosya burasıdır. */
const Store = (() => {
  const KEY = "pawm.data.v1";
  const KEY_API = "pawm.apikey";
  const SCHEMA_VERSION = 1;

  const ASSET_TYPES = {
    nakit:       { label: "Nakit",            mode: "tutar", risk: 1, hedge: false },
    mevduat:     { label: "Banka / Mevduat",  mode: "tutar", risk: 1, hedge: false },
    fon:         { label: "Yatırım Fonu",     mode: "adet",  risk: 2, hedge: false },
    hisse:       { label: "Hisse Senedi",     mode: "adet",  risk: 3, hedge: true  },
    bes:         { label: "BES",              mode: "tutar", risk: 2, hedge: false },
    altin:       { label: "Altın",            mode: "adet",  risk: 2, hedge: true  },
    doviz:       { label: "Döviz",            mode: "adet",  risk: 2, hedge: true  },
    kripto:      { label: "Kripto",           mode: "adet",  risk: 4, hedge: true  },
    gayrimenkul: { label: "Gayrimenkul",      mode: "tutar", risk: 2, hedge: true  },
    diger:       { label: "Diğer",            mode: "tutar", risk: 2, hedge: false },
  };

  const defaults = () => ({
    version: SCHEMA_VERSION,
    settings: {
      inflation: 30, riskProfile: "dengeli", monthlyExpense: 0, monthlySaving: 0,
      age: null, horizon: 10, model: "claude-opus-5-5", anonymize: false,
    },
    assets: [],     // {id,name,type,quantity,unitCost,unitPrice,note,createdAt,updatedAt}
    goals: [],      // {id,name,kind,target,annualExpense,swr,targetDate,useWholePortfolio,currentAmount,monthly,expectedReturn}
    snapshots: [],  // {date:'YYYY-MM-DD', total, cost, byType:{}}
    aiNotes: [],    // {id,date,kind,title,content}
  });

  let data = null;

  function migrate(d) {
    const base = defaults();
    return {
      ...base, ...d,
      version: SCHEMA_VERSION,
      settings: { ...base.settings, ...(d.settings || {}) },
      assets: Array.isArray(d.assets) ? d.assets : [],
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

  function importJSON(text) {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.assets)) throw new Error("Geçersiz yedek dosyası");
    data = migrate(parsed);
    save();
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
    ASSET_TYPES, load, save, setData, onChange, migrate, get data() { return data; }, upsert, remove, snapshot, addAiNote,
    exportJSON, exportObject, importJSON, reset, getApiKey, setApiKey, isKeyRemembered, today, uid,
  };
})();
