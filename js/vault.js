/* Drive dosyası için uçtan uca şifreleme (WebCrypto).
   - Paroladan anahtar: PBKDF2-SHA256 (600.000 tur, 16 bayt rastgele tuz) → AES-GCM 256.
   - Her yüklemede yeni 12 baytlık rastgele IV. GCM kimlik doğrulamalıdır: yanlış parola veya
     kurcalanmış dosya çözülemez.
   - Parola hiçbir yerde saklanmaz. Türetilen anahtar bu cihazda IndexedDB'de "dışa aktarılamaz"
     CryptoKey olarak tutulur (her açılışta parola sorulmasın diye); "Bu cihazda kilitle" ile silinir.
   - Tuz ve tur sayısı dosyanın içinde açıkta durur (gizli değildir). */
const Vault = (() => {
  const FORMAT = "servet-yoneticim-sifreli";
  const ITER = 600000;
  const KEY_META = "pawm.vault";          // {enabled, salt, iter}
  const DB = "pawm-vault", STORE = "keys", KID = "drive";

  let meta = read() || { enabled: false, salt: null, iter: ITER };
  let key = null;                         // CryptoKey (bellekte)
  let loaded = null;

  function read() { try { return JSON.parse(localStorage.getItem(KEY_META)); } catch (_) { return null; } }
  function write() { try { localStorage.setItem(KEY_META, JSON.stringify(meta)); } catch (_) {} }

  const supported = () => !!(window.crypto && crypto.subtle && window.isSecureContext !== false);

  const b64 = (buf) => { let s = ""; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  /* ---------- IndexedDB (anahtar önbelleği) ---------- */
  function idb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function idbDo(mode, fn) {
    const db = await idb();
    try {
      return await new Promise((res, rej) => {
        const tx = db.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => res(req && req.result); tx.onerror = () => rej(tx.error);
      });
    } finally { db.close(); }
  }
  const storeKey = (k, salt) => idbDo("readwrite", (s) => s.put({ key: k, salt }, KID)).catch(() => {});
  const dropKey = () => idbDo("readwrite", (s) => s.delete(KID)).catch(() => {});

  /* Açılışta bir kez: kayıtlı anahtarı belleğe al (tuz eşleşiyorsa). */
  function load() {
    loaded = loaded || (async () => {
      if (!supported() || !meta.enabled || key) return;
      try {
        const rec = await idbDo("readonly", (s) => s.get(KID));
        if (rec && rec.key && rec.salt === meta.salt) key = rec.key;
      } catch (_) {}
    })();
    return loaded;
  }

  async function derive(password, saltB64, iter) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: unb64(saltB64), iterations: iter },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }

  /* ---------- Zarf ---------- */
  const isEnvelope = (o) => !!(o && o.format === FORMAT && o.ct);

  async function encrypt(obj) {
    await load();
    if (!key) { const e = new Error("locked"); e.locked = true; throw e; }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
    return { format: FORMAT, v: 1, kdf: { name: "PBKDF2", hash: "SHA-256", iter: meta.iter, salt: meta.salt },
      cipher: "AES-GCM", iv: b64(iv), ct: b64(ct), updated: new Date().toISOString() };
  }

  /* Şifreli zarfı çöz. Anahtar yoksa / tuz farklıysa / çözülemiyorsa locked hatası. */
  async function decrypt(env) {
    await load();
    const sameSalt = env.kdf && env.kdf.salt === meta.salt;
    if (!key || !sameSalt) {
      const e = new Error("locked"); e.locked = true; e.saltChanged = !!(key && !sameSalt); e.kdf = env.kdf; throw e;
    }
    try {
      const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(env.iv) }, key, unb64(env.ct));
      return JSON.parse(new TextDecoder().decode(pt));
    } catch (_) {
      const e = new Error("locked"); e.locked = true; e.badKey = true; e.kdf = env.kdf; throw e;
    }
  }

  /* Drive'daki dosyanın tuzuyla parolayı dener; doğruysa anahtarı bu cihaza kaydeder. */
  async function unlock(password, env) {
    const kdf = env.kdf || {};
    const k = await derive(password, kdf.salt, kdf.iter || ITER);
    try { await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(env.iv) }, k, unb64(env.ct)); }
    catch (_) { throw new Error("Parola yanlış."); }
    meta = { enabled: true, salt: kdf.salt, iter: kdf.iter || ITER }; write();
    key = k; loaded = Promise.resolve(); await storeKey(k, meta.salt);
  }

  /* Yeni parola (açma veya değiştirme): yeni tuz, yeni anahtar. */
  async function setPassword(password) {
    if (!supported()) throw new Error("Bu tarayıcı WebCrypto desteklemiyor (https veya localhost gerekir).");
    const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
    const k = await derive(password, salt, ITER);
    meta = { enabled: true, salt, iter: ITER }; write();
    key = k; loaded = Promise.resolve(); await storeKey(k, salt);
  }

  async function disable() { meta = { enabled: false, salt: null, iter: ITER }; write(); key = null; loaded = Promise.resolve(); await dropKey(); }
  async function lock() { key = null; loaded = Promise.resolve(); await dropKey(); }

  return {
    supported, isEnvelope, encrypt, decrypt, unlock, setPassword, disable, lock, load,
    get enabled() { return !!meta.enabled; },
    get unlocked() { return !!key; },
  };
})();
