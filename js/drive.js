/* Google Drive senkronizasyonu.
   - Veriler kullanıcının kendi Drive'ında tek bir JSON dosyasında tutulur (drive.file kapsamı:
     uygulama yalnızca kendi oluşturduğu dosyayı görebilir, Drive'ınızın geri kalanına erişemez).
   - Tarayıcıdaki yerel kopya önbellek görevi görür; çevrimdışıyken de çalışır, bağlantı gelince eşitlenir.
   - Çakışma kontrolü Drive dosya sürümü (version) ile yapılır. Günlük anlık görüntüler otomatik birleştirilir.
   - Şifreleme açıksa (Vault) Drive'a yalnızca AES-GCM zarfı yazılır; anahtar yoksa durum "locked" olur ve
     hiçbir şey yüklenmez (şifreli dosyanın üzerine şifresiz veri yazılmasın diye). */
const Drive = (() => {
  const SCOPE = "https://www.googleapis.com/auth/drive.file";
  const FILE_NAME = "servet-yoneticim-veri.json";
  const API = "https://www.googleapis.com/drive/v3/files";
  const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
  const KEY_STATE = "pawm.drive.state";   // {enabled, fileId, version, dirty, lastSync, email}
  const KEY_TOKEN = "pawm.drive.token";   // {token, exp}  — 1 saatlik erişim belirteci
  const KEY_CLIENT = "pawm.drive.clientId";

  let state = readJSON(KEY_STATE) || { enabled: false, fileId: null, version: null, dirty: false, lastSync: null };
  let status = { code: state.enabled ? "idle" : "off", message: "" };
  let tokenClient = null, gisPromise = null, uploadTimer = null, syncing = null;
  const listeners = [];

  function readJSON(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } }
  function writeJSON(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
  const saveState = () => writeJSON(KEY_STATE, state);
  function setStatus(code, message = "") { status = { code, message }; listeners.forEach((fn) => fn(status, state)); }

  function clientId() {
    let own = ""; try { own = localStorage.getItem(KEY_CLIENT) || ""; } catch (_) {}
    return own || (window.APP_CONFIG && window.APP_CONFIG.googleClientId) || "";
  }
  function setClientId(id) { try { id ? localStorage.setItem(KEY_CLIENT, id.trim()) : localStorage.removeItem(KEY_CLIENT); } catch (_) {} tokenClient = null; }

  const supported = () => location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";

  /* ---------- Kimlik doğrulama (Google Identity Services, token modeli) ---------- */
  function loadGis() {
    if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
    gisPromise = gisPromise || new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client"; s.async = true;
      s.onload = res; s.onerror = () => { gisPromise = null; rej(new Error("Google oturum kitaplığı yüklenemedi")); };
      document.head.appendChild(s);
    });
    return gisPromise;
  }

  function cachedToken() {
    const t = readJSON(KEY_TOKEN);
    return t && t.exp > Date.now() + 60_000 ? t.token : null;
  }

  /* interactive=true yalnızca kullanıcı bir butona bastığında (açılır pencere engellenmesin diye). */
  async function getToken(interactive) {
    const t = cachedToken();
    if (t) return t;
    if (!interactive) return null;
    if (!clientId()) throw new Error("Google OAuth istemci kimliği tanımlı değil (Ayarlar → Google Drive).");
    await loadGis();
    return new Promise((resolve, reject) => {
      tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: clientId(),
        scope: SCOPE,
        callback: (resp) => {
          if (resp.error) return reject(new Error("Google yetkilendirmesi başarısız: " + resp.error));
          writeJSON(KEY_TOKEN, { token: resp.access_token, exp: Date.now() + (Number(resp.expires_in) || 3600) * 1000 });
          resolve(resp.access_token);
        },
        error_callback: (err) => reject(new Error(err && err.type === "popup_closed" ? "Google penceresi kapatıldı." : "Google penceresi açılamadı (açılır pencere engelleyiciyi kontrol edin).")),
      });
      tokenClient.requestAccessToken({ prompt: state.enabled ? "" : "consent" });
    });
  }

  async function api(url, opts = {}, interactive = false) {
    const token = await getToken(interactive);
    if (!token) { const e = new Error("auth"); e.auth = true; throw e; }
    const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: "Bearer " + token } });
    if (res.status === 401) { writeJSON(KEY_TOKEN, null); const e = new Error("auth"); e.auth = true; throw e; }
    if (res.status === 404) { const e = new Error("notfound"); e.notFound = true; throw e; }
    if (!res.ok) throw new Error(`Drive hatası ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res;
  }

  /* ---------- Drive dosya işlemleri ---------- */
  async function findFile(interactive) {
    const q = encodeURIComponent(`name='${FILE_NAME}' and trashed=false`);
    const r = await api(`${API}?q=${q}&spaces=drive&orderBy=modifiedTime desc&fields=files(id,version,modifiedTime)`, {}, interactive);
    const { files } = await r.json();
    return files && files[0] ? files[0] : null;
  }
  const meta = async (id, i) => (await api(`${API}/${id}?fields=id,version,modifiedTime,trashed`, {}, i)).json();
  const download = async (id, i) => (await api(`${API}/${id}?alt=media`, {}, i)).json();

  /* ---------- Şifreleme katmanı (Vault) ---------- */
  let lastEnvelope = null;   // kilit açmak için Drive'daki son şifreli zarf (tuz + örnek şifreli metin)
  const payload = async () => (Vault.enabled ? Vault.encrypt(Store.exportObject()) : Store.exportObject());

  /* Uzak dosyayı indir ve gerekiyorsa çöz. {data, forcePush} döner; kilitliyse locked hatası atar. */
  async function pull(id, interactive) {
    const raw = await download(id, interactive);
    if (Vault.isEnvelope(raw)) {
      lastEnvelope = raw;
      return { data: Store.migrate(await Vault.decrypt(raw)), forcePush: false };
    }
    lastEnvelope = null;
    if (Vault.enabled && hasContent(raw)) {
      // Bu cihazda şifreleme açık ama Drive'daki dosya şifresiz: başka cihazda kapatılmış olabilir.
      const accept = confirm(
        "Google Drive'daki veri dosyası artık ŞİFRESİZ (şifreleme başka bir cihazda kapatılmış olabilir).\n\n" +
        "TAMAM → Bu cihazda da şifrelemeyi kapat\n" +
        "İPTAL → Şifrelemeyi koru; dosya yeniden şifrelenerek Drive'a yazılır");
      if (accept) { await Vault.disable(); return { data: Store.migrate(raw), forcePush: false }; }
      return { data: Store.migrate(raw), forcePush: true };
    }
    return { data: Store.migrate(raw), forcePush: Vault.enabled };
  }

  async function create(data, interactive) {
    const boundary = "pawm" + Math.random().toString(36).slice(2);
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      JSON.stringify({ name: FILE_NAME, mimeType: "application/json", description: "Servet Yöneticim uygulama verisi" }) +
      `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(data)}\r\n--${boundary}--`;
    const r = await api(`${UPLOAD}?uploadType=multipart&fields=id,version,modifiedTime`, {
      method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body,
    }, interactive);
    return r.json();
  }
  async function update(id, data, interactive) {
    const r = await api(`${UPLOAD}/${id}?uploadType=media&fields=id,version,modifiedTime`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
    }, interactive);
    return r.json();
  }

  /* ---------- Birleştirme ---------- */
  const content = (d) => JSON.stringify({ a: d.assets, g: d.goals, s: d.settings, n: d.aiNotes });
  const hasContent = (d) => !!(d && (d.assets?.length || d.goals?.length));
  function hash(str) { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return String(h); }

  function mergeSnapshots(a = [], b = []) {
    const m = new Map();
    for (const s of a) m.set(s.date, s);
    for (const s of b) if (!m.has(s.date)) m.set(s.date, s);
    return [...m.values()].sort((x, y) => x.date.localeCompare(y.date));
  }

  /* Hem yerel hem uzak değiştiyse: içerik aynıysa otomatik birleştir, farklıysa kullanıcıya sor. */
  function resolveConflict(local, remote) {
    if (content(local) === content(remote)) return { data: { ...remote, snapshots: mergeSnapshots(local.snapshots, remote.snapshots) }, push: true };
    const takeRemote = confirm(
      "Google Drive'daki veriler başka bir cihazda değiştirilmiş, bu cihazda da henüz yüklenmemiş değişiklikler var.\n\n" +
      "TAMAM → Drive'daki sürümü kullan (bu cihazdaki son değişiklikler kaybolur)\n" +
      "İPTAL → Bu cihazdaki sürümü Drive'a yaz (diğer cihazdaki değişiklikler kaybolur)");
    const base = takeRemote ? remote : local;
    return { data: { ...base, snapshots: mergeSnapshots(base.snapshots, takeRemote ? local.snapshots : remote.snapshots) }, push: true };
  }

  /* ---------- Senkronizasyon ---------- */
  async function sync({ interactive = false } = {}) {
    if (!state.enabled) return;
    if (syncing) return syncing;
    syncing = (async () => {
      setStatus("syncing");
      try {
        const local = Store.data;
        let file = state.fileId ? await meta(state.fileId, interactive).catch((e) => { if (e.notFound) return null; throw e; }) : null;
        if (file && file.trashed) file = null;
        if (!file) file = await findFile(interactive);

        if (!file) {
          // Drive'da dosya yok → yerel veriyi yükle
          const created = await create(await payload(), interactive);
          Object.assign(state, { fileId: created.id, version: created.version, dirty: false });
        } else if (String(file.version) === String(state.version) && file.id === state.fileId) {
          // Uzakta değişiklik yok
          if (state.dirty) {
            const up = await update(file.id, await payload(), interactive);
            Object.assign(state, { version: up.version, dirty: false });
          }
        } else {
          // Uzak dosya başka cihazda değişti (veya bu cihaz ilk kez bağlanıyor)
          const pulled = await pull(file.id, interactive);
          const remote = pulled.data;
          // Yalnızca günlük anlık görüntü değiştiyse bu "yerel değişiklik" sayılmaz.
          const localChanged = state.syncedHash ? hash(content(local)) !== state.syncedHash : hasContent(local);
          let result;
          if (!localChanged || content(local) === content(remote)) {
            const snaps = mergeSnapshots(remote.snapshots, local.snapshots);
            result = { data: { ...remote, snapshots: snaps }, push: snaps.length !== remote.snapshots.length };
          } else if (!hasContent(remote)) {
            result = { data: { ...local, snapshots: mergeSnapshots(local.snapshots, remote.snapshots) }, push: true };
          } else {
            result = resolveConflict(local, remote);
          }
          Store.setData(result.data);
          state.fileId = file.id; state.version = file.version;
          if (result.push || pulled.forcePush) {
            const up = await update(file.id, await payload(), interactive);
            state.version = up.version;
          }
          state.dirty = false;
          window.dispatchEvent(new CustomEvent("pawm:remote-data"));
        }
        state.lastSync = new Date().toISOString();
        state.syncedHash = hash(content(Store.data));
        saveState();
        setStatus("ok");
      } catch (e) {
        saveState();
        if (e.auth) setStatus("auth", "Google oturumu gerekli");
        else if (e.locked) setStatus("locked", e.saltChanged || e.badKey
          ? "Parola başka bir cihazda değiştirilmiş — yeni parolayı girin"
          : "Drive verisi şifreli — bu cihazda parola gerekli");
        else if (!navigator.onLine) setStatus("offline", "Çevrimdışı — değişiklikler bağlantı gelince yüklenecek");
        else { console.error(e); setStatus("error", e.message); }
      } finally { syncing = null; }
    })();
    return syncing;
  }

  /* Store her kaydettiğinde: kirli işaretle ve kısa gecikmeyle yükle */
  function onLocalChange() {
    if (!state.enabled) return;
    state.dirty = true; saveState();
    setStatus(cachedToken() ? "pending" : "auth", cachedToken() ? "" : "Google oturumu gerekli");
    clearTimeout(uploadTimer);
    uploadTimer = setTimeout(() => sync(), 1500);
  }

  async function connect() {
    if (!supported()) throw new Error("Google Drive yalnızca https:// (ör. GitHub Pages) veya http://localhost üzerinden açıldığında çalışır.");
    if (!clientId()) throw new Error("Önce Google OAuth istemci kimliğini girin.");
    const firstTime = !state.enabled;
    await getToken(true); // kullanıcı tıklamasıyla açılır pencere
    if (firstTime) {
      state = { enabled: true, fileId: null, version: null, dirty: hasContent(Store.data), lastSync: null, syncedHash: null };
      saveState();
    }
    await sync({ interactive: true });
  }

  /* Şifreli Drive dosyasının kilidini bu cihazda aç (parola doğrulanır, anahtar cihazda saklanır). */
  async function unlock(password) {
    await getToken(true);
    let env = lastEnvelope;
    if (!env) {
      const file = state.fileId ? await meta(state.fileId, true).catch(() => null) : null;
      const f = file && !file.trashed ? file : await findFile(true);
      const raw = f ? await download(f.id, true) : null;
      env = Vault.isEnvelope(raw) ? raw : null;
    }
    if (!env) throw new Error("Drive'daki dosya şifreli değil — kilit açmaya gerek yok.");
    await Vault.unlock(password, env);
    await sync({ interactive: true });
  }

  /* Yerel veriyi hemen (gerekirse şifreleyerek) yükle — önce uzak değişiklikler çekilir. */
  async function pushNow() {
    if (!state.enabled) return;
    state.dirty = true; saveState();
    await sync({ interactive: true });
  }

  /* Drive'daki dosyanın üzerine bu cihazdaki veriyi yaz (parola unutulduğunda). */
  async function overwrite() {
    if (!state.enabled) return;
    await getToken(true);
    const file = await findFile(true);
    const body = await payload();
    const up = file ? await update(file.id, body, true) : await create(body, true);
    Object.assign(state, { fileId: up.id || file.id, version: up.version, dirty: false, lastSync: new Date().toISOString(), syncedHash: hash(content(Store.data)) });
    lastEnvelope = null; saveState(); setStatus("ok");
  }

  function disconnect() {
    const t = cachedToken();
    if (t && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(t, () => {});
    writeJSON(KEY_TOKEN, null);
    state = { enabled: false, fileId: null, version: null, dirty: false, lastSync: null };
    saveState(); setStatus("off");
  }

  function init() {
    Store.onChange(onLocalChange);
    window.addEventListener("online", () => state.enabled && sync());
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && state.enabled) sync(); });
    if (state.enabled) {
      if (cachedToken()) sync(); else setStatus("auth", "Google oturumu gerekli");
    }
  }

  return {
    init, connect, disconnect, sync, supported, clientId, setClientId, unlock, pushNow, overwrite,
    onStatus: (fn) => listeners.push(fn),
    get status() { return status; }, get state() { return state; }, FILE_NAME,
  };
})();
