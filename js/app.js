/* Arayüz denetleyicisi */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = Charts.esc;
  const T = Store.ASSET_TYPES;

  Store.load();
  const D = () => Store.data;
  const S = () => Calc.summary(D().assets);

  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2600);
  }

  function refresh() {
    Store.snapshot(S());
    renderDashboard(); renderAssets(); renderGoals(); renderReport(); renderSaved();
  }

  /* ---------- Navigasyon ---------- */
  function show(view) {
    $$(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + view));
    Charts.hideTip();
    if (location.hash !== "#" + view) history.replaceState(null, "", "#" + view);
    window.scrollTo(0, 0);
  }
  $$(".nav-btn").forEach((b) => b.addEventListener("click", () => show(b.dataset.view)));

  /* ---------- Dashboard ---------- */
  function renderDashboard() {
    const d = D(), s = S(), st = d.settings;
    $("#dash-date").textContent = Fmt.date(new Date());
    const day = Calc.period(d.snapshots, 1, s, st.inflation);
    const month = Calc.period(d.snapshots, 30, s, st.inflation);
    const fire = d.goals.find((g) => g.kind === "fire") || d.goals[0];
    const fireR = fire ? Calc.goal(fire, s.total, st.inflation) : null;
    const tiles = [
      { label: "Toplam Varlık", value: Fmt.tl(s.total), sub: `${d.assets.length} varlık` },
      { label: "Kâr / Zarar", value: `<span class="${Fmt.cls(s.pl)}">${Fmt.tl(s.pl)}</span>`, sub: `<span class="${Fmt.cls(s.pl)}">${Fmt.pct(s.plPct)}</span> · maliyet ${Fmt.tl(s.cost)}` },
      { label: "Son 30 Gün", value: month && month.elapsedDays > 0 ? `<span class="${Fmt.cls(month.nominal)}">${Fmt.pct(month.nominal)}</span>` : "—", sub: month && month.elapsedDays > 0 ? `Reel: <span class="${Fmt.cls(month.real)}">${Fmt.pct(month.real)}</span> · ${month.elapsedDays} gün` : "Veri birikiyor" },
      { label: "Bugünkü Değişim", value: day && day.elapsedDays > 0 ? `<span class="${Fmt.cls(day.change)}">${Fmt.tl(day.change)}</span>` : "—", sub: day && day.elapsedDays > 0 ? `${Fmt.pct(day.nominal)} · ${Fmt.date(day.from)}'den beri` : "İlk kayıt bugün" },
      fireR ? { label: fire.name, value: Fmt.pctPlain(fireR.progress, 0), sub: `Kalan: ${Fmt.months(fireR.monthsToTarget)}` } : { label: "Hedef", value: "—", sub: "Hedef ekleyin" },
    ];
    $("#dash-tiles").innerHTML = tiles.map((t) => `<div class="tile"><div class="label">${esc(t.label)}</div><div class="value">${t.value}</div><div class="sub">${t.sub}</div></div>`).join("");

    const alloc = Object.entries(s.byType).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
      .map(([k, v]) => ({ label: T[k]?.label || k, value: v, sub: `${d.assets.filter((a) => a.type === k).length} varlık` }));
    Charts.bars($("#dash-alloc"), alloc, s.total);

    Charts.line($("#dash-history"), [
      { name: "Portföy değeri", color: "var(--series-1)", points: d.snapshots.map((x) => ({ x: x.date, y: x.total })) },
      { name: "Yatırılan maliyet", color: "var(--series-2)", dashed: true, points: d.snapshots.map((x) => ({ x: x.date, y: x.cost || 0 })) },
    ]);

    $("#dash-goals").innerHTML = d.goals.length ? d.goals.map((g) => {
      const r = Calc.goal(g, s.total, st.inflation);
      return `<div class="goal-mini"><div class="top"><b>${esc(g.name)}</b><span class="num">${Fmt.pctPlain(r.progress, 0)}</span></div>
        <div class="progress"><span style="width:${r.progress * 100}%"></span></div>
        <div class="muted small">${Fmt.tl(r.current)} / ${Fmt.tl(r.target)} · ${Fmt.months(r.monthsToTarget)}${g.targetDate ? (r.onTrack ? " · yolunda" : " · hedef tarihin gerisinde") : ""}</div></div>`;
    }).join("") : `<div class="empty small">Henüz hedef yok. <a href="#goals" data-go="goals">Hedef ekleyin</a>.</div>`;

    const icon = { ok: "✓", warn: "!", crit: "×" };
    $("#dash-flags").innerHTML = Calc.healthFlags(d.assets, s, st)
      .map((f) => `<li class="${f.level}"><span class="ic" aria-label="${f.level}">${icon[f.level]}</span><span>${esc(f.text)}</span></li>`).join("");

    const last = d.aiNotes[0];
    $("#dash-ai").innerHTML = last
      ? `<details class="saved-item"><summary><span>✦ Son AI notu: <b>${esc(last.title)}</b></span><span class="muted small">${Fmt.date(last.date)}</span></summary><div class="md">${renderMarkdown(last.content)}</div></details>`
      : `<button class="btn" data-go="ai">✦ AI ile portföy analizi yap</button>`;
  }
  /* ---------- Tutarları gizle / göster ---------- */
  const EYE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
  const EYE_OFF = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.9 17.9A10.4 10.4 0 0 1 12 19c-6.5 0-10-7-10-7a18.4 18.4 0 0 1 4.1-5.1M9.9 5.2A9.6 9.6 0 0 1 12 5c6.5 0 10 7 10 7a18.6 18.6 0 0 1-2.2 3.2M14.1 14.1a3 3 0 1 1-4.2-4.2"/><path d="M2 2l20 20"/></svg>`;
  function renderMaskBtn() {
    const b = $("#btn-mask"), m = Fmt.masked;
    b.innerHTML = m ? EYE_OFF : EYE;
    b.setAttribute("aria-pressed", String(m));
    b.setAttribute("aria-label", m ? "Tutarları göster" : "Tutarları gizle");
    b.title = m ? "Tutarları göster" : "Tutarları gizle";
    document.body.classList.toggle("masked", m);
  }
  $("#btn-mask").addEventListener("click", () => {
    Fmt.setMasked(!Fmt.masked); renderMaskBtn(); refresh();
    toast(Fmt.masked ? "Tutarlar gizlendi" : "Tutarlar gösteriliyor");
  });

  document.addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]");
    if (go) { e.preventDefault(); show(go.dataset.go); }
  });

  /* ---------- Varlıklar ---------- */
  $("#asset-filter").innerHTML = `<option value="">Tüm türler</option>` + Object.entries(T).map(([k, t]) => `<option value="${k}">${t.label}</option>`).join("");
  $("#asset-filter").addEventListener("change", renderAssets);

  function renderAssets() {
    const filter = $("#asset-filter").value;
    const s = S();
    const list = D().assets.filter((a) => !filter || a.type === filter).sort((a, b) => Calc.value(b) - Calc.value(a));
    const table = $("#asset-table");
    if (!list.length) { table.innerHTML = `<tr><td class="empty">Henüz varlık yok. “+ Varlık Ekle” ile başlayın.</td></tr>`; return; }
    let tv = 0, tc = 0;
    const rows = list.map((a) => {
      const v = Calc.value(a), c = Calc.cost(a), pl = v - c; tv += v; tc += c;
      const qty = T[a.type]?.mode === "adet" ? `${Fmt.num(a.quantity)} × ${Fmt.tl2(a.unitPrice)}` : "";
      return `<tr>
        <td><b>${esc(a.name)}</b><div class="muted small">${qty}${a.note ? (qty ? " · " : "") + esc(a.note) : ""}</div></td>
        <td class="hide-sm"><span class="tag">${T[a.type]?.label || a.type}</span></td>
        <td class="num">${Fmt.tl(v)}<div class="muted small">${Fmt.pctPlain(s.total ? v / s.total : 0)}</div></td>
        <td class="num hide-sm">${Fmt.tl(c)}</td>
        <td class="num ${Fmt.cls(pl)}">${Fmt.tl(pl)}<div class="small">${c > 0 ? Fmt.pct(pl / c) : ""}</div></td>
        <td class="num hide-sm muted small">${Fmt.date(a.updatedAt)}</td>
        <td class="num"><button class="btn small" data-edit="${a.id}">Düzenle</button></td></tr>`;
    }).join("");
    table.innerHTML = `<thead><tr><th>Varlık</th><th class="hide-sm">Tür</th><th class="num">Güncel Değer</th><th class="num hide-sm">Maliyet</th><th class="num">Kâr/Zarar</th><th class="num hide-sm">Güncelleme</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td>Toplam</td><td class="hide-sm"></td><td class="num">${Fmt.tl(tv)}</td><td class="num hide-sm">${Fmt.tl(tc)}</td><td class="num ${Fmt.cls(tv - tc)}">${Fmt.tl(tv - tc)}</td><td class="hide-sm"></td><td></td></tr></tfoot>`;
  }
  $("#asset-table").addEventListener("click", (e) => {
    const b = e.target.closest("[data-edit]");
    if (b) assetModal(D().assets.find((a) => a.id === b.dataset.edit));
  });
  $("#btn-add-asset").addEventListener("click", () => assetModal());

  /* ---------- Modal yardımcıları ---------- */
  const modal = $("#modal"), mform = $("#modal-form");
  function openModal(html, onSubmit) {
    mform.innerHTML = html;
    mform.onsubmit = (e) => {
      const action = e.submitter?.value;
      if (action === "cancel") return;
      if (action === "delete") { onSubmit(null, "delete"); return; }
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(mform));
      $$("input[type=checkbox]", mform).forEach((c) => (fd[c.name] = c.checked));
      if (onSubmit(fd, "save") !== false) modal.close();
    };
    modal.showModal();
    const first = $("input, select", mform); first && first.focus();
  }
  const cancelBtn = `<button class="btn" value="cancel" formnovalidate>Vazgeç</button>`;

  function assetModal(a) {
    const edit = !!a;
    a = a || { type: "hisse", quantity: "", unitCost: "", unitPrice: "", name: "", note: "" };
    const typeOpts = Object.entries(T).map(([k, t]) => `<option value="${k}" ${k === a.type ? "selected" : ""}>${t.label}</option>`).join("");
    openModal(`
      <h2>${edit ? "Varlığı Düzenle" : "Yeni Varlık"}</h2>
      <label>Tür<select name="type" id="f-type">${typeOpts}</select></label>
      <label>Ad<input name="name" required value="${esc(a.name)}" placeholder="Örn: THYAO, Gram altın, USD"></label>
      <label data-adet>Miktar / adet<input name="quantity" type="number" step="any" min="0" value="${a.quantity}"></label>
      <label data-adet>Ortalama alış fiyatı (TL)<input name="unitCost" type="number" step="any" min="0" value="${a.unitCost}"></label>
      <label data-adet class="full">Güncel birim fiyat (TL)<input name="unitPrice" type="number" step="any" min="0" value="${a.unitPrice}"></label>
      <label data-tutar>Yatırılan tutar / anapara (TL)<input name="costTotal" type="number" step="any" min="0" value="${edit ? Calc.cost(a) : ""}"></label>
      <label data-tutar>Güncel değer (TL)<input name="valueTotal" type="number" step="any" min="0" value="${edit ? Calc.value(a) : ""}"></label>
      <label class="full">Not (isteğe bağlı)<input name="note" value="${esc(a.note || "")}" placeholder="Örn: vade 3 ay, %45 faiz"></label>
      <div class="actions">${edit ? `<button class="btn danger" value="delete" formnovalidate>Sil</button><span class="spacer"></span>` : ""}${cancelBtn}<button class="btn primary" value="save">Kaydet</button></div>
    `, (fd, action) => {
      if (action === "delete") { if (confirm(`“${a.name}” silinsin mi?`)) { Store.remove("assets", a.id); refresh(); toast("Varlık silindi"); } return; }
      const mode = T[fd.type].mode;
      const item = { id: a.id, name: fd.name.trim(), type: fd.type, note: fd.note.trim() };
      if (mode === "adet") {
        Object.assign(item, { quantity: +fd.quantity || 0, unitCost: +fd.unitCost || 0, unitPrice: +fd.unitPrice || 0 });
      } else {
        Object.assign(item, { quantity: 1, unitCost: +fd.costTotal || 0, unitPrice: +fd.valueTotal || 0 });
      }
      if (!(item.quantity * item.unitPrice >= 0)) { alert("Geçerli değerler girin"); return false; }
      Store.upsert("assets", item); refresh(); toast(edit ? "Varlık güncellendi" : "Varlık eklendi");
    });
    const sync = () => {
      const mode = T[$("#f-type").value].mode;
      $$("[data-adet]", mform).forEach((l) => { l.hidden = mode !== "adet"; $("input", l).required = mode === "adet" && $("input", l).name !== "unitCost"; });
      $$("[data-tutar]", mform).forEach((l) => { l.hidden = mode !== "tutar"; $("input", l).required = mode === "tutar" && $("input", l).name === "valueTotal"; });
    };
    $("#f-type").addEventListener("change", sync); sync();
  }

  /* ---------- Hedefler ---------- */
  const KIND = { fire: "Finansal özgürlük", retirement: "Emeklilik", savings: "Birikim hedefi" };
  $("#btn-add-goal").addEventListener("click", () => goalModal());

  function renderGoals() {
    const d = D(), s = S(), st = d.settings;
    if (!d.goals.length) {
      $("#goal-list").innerHTML = `<div class="card empty">Henüz hedef yok. Örneğin “Finansal özgürlük” hedefi ekleyerek gereken birikimi ve süreyi hesaplayın.</div>`;
      return;
    }
    $("#goal-list").innerHTML = d.goals.map((g) => {
      const r = Calc.goal(g, s.total, st.inflation);
      const dateBlock = g.targetDate ? `
        <div><span>Hedef tarih</span><b>${Fmt.date(g.targetDate)}</b></div>
        <div><span>Gerekli aylık yatırım</span><b class="${r.requiredMonthly > r.monthly ? "neg" : "pos"}">${Fmt.tl(r.requiredMonthly)}</b></div>
        <div><span>Tarihte tahmini değer (reel)</span><b>${Fmt.tl(r.projectedAtDate)}</b></div>
        <div><span>Hedefin nominal karşılığı</span><b>${Fmt.tl(r.nominalTargetAtDate)}</b></div>` : "";
      return `<div class="card">
        <div class="chat-head"><div><span class="tag">${KIND[g.kind]}</span><h2 style="margin:6px 0 0">${esc(g.name)}</h2></div><button class="btn small" data-goal="${g.id}">Düzenle</button></div>
        <div class="progress" style="margin-top:12px"><span style="width:${r.progress * 100}%"></span></div>
        <div class="small"><b>${Fmt.pctPlain(r.progress, 1)}</b> · ${Fmt.tl(r.current)} / ${Fmt.tl(r.target)}</div>
        <div class="goal-stats">
          <div><span>Hedefe kalan süre</span><b>${Fmt.months(r.monthsToTarget)}</b></div>
          <div><span>Tahmini ulaşma</span><b>${r.reachDate ? Fmt.date(r.reachDate) : "—"}</b></div>
          <div><span>Aylık katkı</span><b>${Fmt.tl(r.monthly)}</b></div>
          <div><span>Reel getiri varsayımı</span><b>${Fmt.pct(r.real)}</b> <span class="muted">(nominal %${g.expectedReturn})</span></div>
          ${g.kind !== "savings" ? `<div><span>Yıllık harcama / çekim oranı</span><b>${Fmt.tl(g.annualExpense)} / %${g.swr}</b></div>` : ""}
          ${dateBlock}
        </div>
        ${g.targetDate && !r.onTrack ? `<p class="small neg" style="margin:10px 0 0">Mevcut katkıyla hedef tarihte ulaşılamıyor; aylık katkıyı ${Fmt.tl(r.requiredMonthly)} seviyesine çıkarmak veya tarihi ertelemek gerekebilir.</p>` : ""}
      </div>`;
    }).join("");
  }
  $("#goal-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-goal]");
    if (b) goalModal(D().goals.find((g) => g.id === b.dataset.goal));
  });

  function goalModal(g) {
    const edit = !!g, st = D().settings;
    g = g || { kind: "fire", name: "Finansal özgürlük", annualExpense: (st.monthlyExpense || 0) * 12 || "", swr: 4, target: "", targetDate: "", useWholePortfolio: true, currentAmount: "", monthly: st.monthlySaving || "", expectedReturn: Math.max(st.inflation + 5, 10) };
    openModal(`
      <h2>${edit ? "Hedefi Düzenle" : "Yeni Hedef"}</h2>
      <label>Hedef tipi<select name="kind" id="g-kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}" ${k === g.kind ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label>Hedef adı<input name="name" required value="${esc(g.name)}"></label>
      <label data-k="fire">Yıllık harcama — bugünün parasıyla (TL)<input name="annualExpense" type="number" step="any" min="0" value="${g.annualExpense}"></label>
      <label data-k="fire">Güvenli çekim oranı (%)<input name="swr" type="number" step="0.1" min="0.5" max="15" value="${g.swr}"></label>
      <p class="hint" data-k="fire">Hedef birikim = yıllık harcama ÷ çekim oranı (ör. %4 → 25 kat).</p>
      <label data-k="savings" class="full">Hedef tutar — bugünün parasıyla (TL)<input name="target" type="number" step="any" min="0" value="${g.target}"></label>
      <label>Hedef tarih (isteğe bağlı)<input name="targetDate" type="date" value="${g.targetDate || ""}"></label>
      <label>Aylık yatırım (TL)<input name="monthly" type="number" step="any" min="0" value="${g.monthly}"></label>
      <label>Beklenen yıllık nominal getiri (%)<input name="expectedReturn" type="number" step="0.1" required value="${g.expectedReturn}"></label>
      <label>Enflasyon varsayımı<input disabled value="%${st.inflation} (Ayarlar)"></label>
      <label class="check full"><input type="checkbox" name="useWholePortfolio" id="g-whole" ${g.useWholePortfolio ? "checked" : ""}> Mevcut birikim olarak tüm portföyü kullan</label>
      <label class="full" id="g-current">Bu hedefe ayrılan mevcut birikim (TL)<input name="currentAmount" type="number" step="any" min="0" value="${g.currentAmount}"></label>
      <div class="actions">${edit ? `<button class="btn danger" value="delete" formnovalidate>Sil</button><span class="spacer"></span>` : ""}${cancelBtn}<button class="btn primary" value="save">Kaydet</button></div>
    `, (fd, action) => {
      if (action === "delete") { if (confirm("Hedef silinsin mi?")) { Store.remove("goals", g.id); refresh(); } return; }
      const item = {
        id: g.id, kind: fd.kind, name: fd.name.trim(), annualExpense: +fd.annualExpense || 0, swr: +fd.swr || 4,
        target: +fd.target || 0, targetDate: fd.targetDate || "", monthly: +fd.monthly || 0, expectedReturn: +fd.expectedReturn || 0,
        useWholePortfolio: !!fd.useWholePortfolio, currentAmount: +fd.currentAmount || 0,
      };
      if (item.kind === "savings" ? !item.target : !item.annualExpense) { alert("Hedef tutarı veya yıllık harcamayı girin."); return false; }
      Store.upsert("goals", item); refresh(); toast("Hedef kaydedildi");
    });
    const sync = () => {
      const k = $("#g-kind").value;
      $$("[data-k]", mform).forEach((el) => (el.hidden = (el.dataset.k === "fire") !== (k !== "savings")));
      $("#g-current").hidden = $("#g-whole").checked;
    };
    $("#g-kind").addEventListener("change", sync); $("#g-whole").addEventListener("change", sync); sync();
  }

  /* ---------- AI Danışman ---------- */
  let chat = []; // {role, content} — yalnızca bellekte tutulur
  const log = $("#chat-log");
  let busy = false;

  function addBubble(role, html) {
    const div = document.createElement("div");
    div.className = "msg " + role;
    div.innerHTML = html;
    log.appendChild(div); log.scrollTop = log.scrollHeight;
    return div;
  }

  function setBusy(b) {
    busy = b;
    $$("#view-ai button, #report-ai").forEach((x) => (x.disabled = b));
  }

  /* Görev çalıştır: sohbetin ilk mesajına güncel portföy verisi eklenir */
  async function ask(userText, { title, web = false, save = true, target } = {}) {
    if (busy) return;
    setBusy(true);
    const firstTurn = chat.length === 0;
    const content = (firstTurn ? AI.contextMessage() + "\n\n" : "") + userText;
    chat.push({ role: "user", content });
    if (!target) addBubble("user", esc(title || userText));
    const out = target || addBubble("assistant", `<div class="md typing">Düşünüyor…</div>`);
    const body = target || $(".md", out);
    if (target) { body.classList.add("typing"); body.textContent = "Düşünüyor…"; }
    try {
      const res = await AI.run(chat, { web, onText: (t) => { body.innerHTML = renderMarkdown(t); log.scrollTop = log.scrollHeight; } });
      body.classList.remove("typing");
      body.innerHTML = renderMarkdown(res.text);
      if (res.sources.length) {
        const uniq = [...new Map(res.sources.map((s) => [s.url, s])).values()].slice(0, 8);
        body.insertAdjacentHTML("beforeend", `<p class="small muted">Kaynaklar: ${uniq.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title || s.url)}</a>`).join(" · ")}</p>`);
      }
      chat.push({ role: "assistant", content: res.text });
      if (!target) out.insertAdjacentHTML("beforeend", `<div class="meta"><span>${esc(res.model || "")}</span>${save ? "" : ""}<button class="btn ghost small" data-save>Kaydet</button></div>`);
      const saveIt = () => { Store.addAiNote({ kind: "chat", title: title || userText.slice(0, 60), content: res.text }); renderSaved(); renderDashboard(); toast("AI notu kaydedildi"); };
      if (save && title) saveIt();
      const sb = $("[data-save]", out); if (sb) { if (save && title) sb.remove(); else sb.onclick = () => { saveIt(); sb.remove(); }; }
      return res;
    } catch (err) {
      chat.pop();
      body.classList.remove("typing");
      body.innerHTML = `<p class="neg">${esc(friendlyError(err))}</p>`;
    } finally { setBusy(false); }
  }

  function friendlyError(err) {
    const status = err?.status;
    if (status === 401) return "API anahtarı geçersiz. Ayarlar'dan kontrol edin.";
    if (status === 429) return "İstek sınırına ulaşıldı. Biraz sonra tekrar deneyin.";
    if (status === 529 || status >= 500) return "Anthropic API şu an yoğun. Biraz sonra tekrar deneyin.";
    if (err?.name === "TypeError" && /import|fetch/i.test(err.message)) return "AI kütüphanesi yüklenemedi; internet bağlantınızı kontrol edin.";
    return err?.message || String(err);
  }

  $$("[data-ai]").forEach((b) => b.addEventListener("click", () => {
    const t = AI.TASKS[b.dataset.ai];
    ask(t.prompt, { title: t.title });
  }));
  $("#opp-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const idea = $("#opp-input").value.trim(); if (!idea) return;
    const t = AI.TASKS.opportunity(idea);
    ask(t.prompt, { title: t.title, web: $("#opp-web").checked });
    $("#opp-input").value = "";
  });
  $("#chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = $("#chat-input").value.trim(); if (!q) return;
    $("#chat-input").value = "";
    ask(q, { save: false });
  });
  $("#chat-clear").addEventListener("click", () => { chat = []; log.innerHTML = ""; });

  /* ---------- Raporlar ---------- */
  let reportDays = 1;
  const PERIOD_LABEL = { 1: "Günlük", 7: "Haftalık", 30: "Aylık" };
  $$("#report-period button").forEach((b) => b.addEventListener("click", () => {
    $$("#report-period button").forEach((x) => x.classList.toggle("active", x === b));
    reportDays = +b.dataset.p; $("#report-ai-out").innerHTML = ""; renderReport();
  }));

  function reportMarkdown() {
    const d = D(), s = S(), st = d.settings;
    const p = Calc.period(d.snapshots, reportDays, s, st.inflation);
    const label = PERIOD_LABEL[reportDays];
    const hasTypeHistory = !!(p && p.elapsedDays > 0 && p.past.byType && Object.keys(p.past.byType).length);
    const lines = [`# ${label} Finansal Durum Raporu — ${Fmt.date(new Date())}`, ""];
    lines.push(`## Özet`,
      `- Toplam varlık: **${Fmt.tl(s.total)}**`,
      `- Toplam maliyet: ${Fmt.tl(s.cost)} · Kâr/zarar: **${Fmt.tl(s.pl)} (${Fmt.pct(s.plPct)})**`);
    if (p && p.elapsedDays > 0) {
      lines.push(`- Dönem (${Fmt.date(p.from)} → bugün, ${p.elapsedDays} gün): ${Fmt.tl(p.change)} (${Fmt.pct(p.nominal)}), reel ${Fmt.pct(p.real)}`,
        `  - Yeni yatırım/çekim etkisi: ${Fmt.tl(p.costChange)} · Piyasa etkisi: ${Fmt.tl(p.market)}`);
    } else lines.push(`- Dönem karşılaştırması için yeterli geçmiş veri yok (ilk kayıt: ${d.snapshots[0] ? Fmt.date(d.snapshots[0].date) : "bugün"}).`);
    lines.push("", `## Varlık Dağılımı`, `| Tür | Değer | Pay |${hasTypeHistory ? " Dönem değişimi |" : ""}`, `|---|---|---|${hasTypeHistory ? "---|" : ""}`);
    for (const [k, v] of Object.entries(s.byType).sort((a, b) => b[1] - a[1])) {
      const prev = p?.past?.byType?.[k] || 0;
      lines.push(`| ${T[k]?.label || k} | ${Fmt.tl(v)} | ${Fmt.pctPlain(s.total ? v / s.total : 0)} |${hasTypeHistory ? ` ${Fmt.tl(v - prev)} |` : ""}`);
    }
    const ranked = d.assets.filter((a) => Calc.cost(a) > 0).map((a) => ({ a, r: (Calc.value(a) - Calc.cost(a)) / Calc.cost(a) })).sort((x, y) => y.r - x.r);
    if (ranked.length) {
      const arrow = (r) => (r >= 0 ? "▲" : "▼");
      lines.push("", `## Performans (alıştan bu yana)`, `**En iyi:**`);
      ranked.slice(0, 3).forEach(({ a, r }) => lines.push(`- ${arrow(r)} ${a.name}: ${Fmt.pct(r)}`));
      if (ranked.length > 3) {
        lines.push("", `**En zayıf:**`);
        ranked.slice(-Math.min(3, ranked.length - 3)).reverse().forEach(({ a, r }) => lines.push(`- ${arrow(r)} ${a.name}: ${Fmt.pct(r)}`));
      }
    }
    if (d.goals.length) {
      lines.push("", `## Hedefler`);
      d.goals.forEach((g) => { const r = Calc.goal(g, s.total, st.inflation); lines.push(`- ${g.name}: ${Fmt.pctPlain(r.progress)} (${Fmt.tl(r.current)} / ${Fmt.tl(r.target)}), kalan süre ${Fmt.months(r.monthsToTarget)}${g.targetDate ? (r.onTrack ? ", yolunda" : `, gerekli aylık ${Fmt.tl(r.requiredMonthly)}`) : ""}`); });
    }
    lines.push("", `## Sağlık Kontrolü`);
    Calc.healthFlags(d.assets, s, st).forEach((f) => lines.push(`- ${f.level === "ok" ? "✓" : f.level === "warn" ? "⚠" : "✖"} ${f.text}`));
    lines.push("", `_Enflasyon varsayımı: %${st.inflation}/yıl. Bu rapor bilgilendirme amaçlıdır; getiri garantisi içermez._`);
    return lines.join("\n");
  }
  function renderReport() { $("#report-body").innerHTML = `<div class="md">${renderMarkdown(reportMarkdown())}</div>`; }

  $("#report-copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(Fmt.unmasked(reportMarkdown) +($("#report-ai-out").innerText ? "\n\n## AI Yorumu\n" + $("#report-ai-out").innerText : "")); toast("Rapor panoya kopyalandı"); }
    catch { toast("Kopyalanamadı"); }
  });
  $("#report-print").addEventListener("click", () => window.print());
  $("#report-ai").addEventListener("click", async () => {
    const t = AI.TASKS.report(PERIOD_LABEL[reportDays], Fmt.unmasked(reportMarkdown));
    const box = $("#report-ai-out");
    box.innerHTML = `<h3>✦ AI Yorumu</h3><div class="md"></div>`;
    chat = []; log.innerHTML = "";
    await ask(t.prompt, { title: t.title, target: $(".md", box) });
  });

  function renderSaved() {
    const notes = D().aiNotes;
    $("#saved-reports").innerHTML = notes.length ? notes.map((n) => `
      <details class="saved-item"><summary><span>${esc(n.title)}</span><span class="muted small">${Fmt.date(n.date)} <button class="btn ghost small" data-del-note="${n.id}">Sil</button></span></summary>
      <div class="md">${renderMarkdown(n.content)}</div></details>`).join("")
      : `<div class="empty small">AI analizleri burada saklanır.</div>`;
  }
  $("#saved-reports").addEventListener("click", (e) => {
    const b = e.target.closest("[data-del-note]");
    if (b) { e.preventDefault(); Store.data.aiNotes = Store.data.aiNotes.filter((n) => n.id !== b.dataset.delNote); Store.save(); renderSaved(); renderDashboard(); }
  });

  /* ---------- Ayarlar ---------- */
  function fillSettings() {
    const f = $("#settings-form"), st = D().settings;
    for (const k of ["inflation", "riskProfile", "monthlyExpense", "monthlySaving", "age", "horizon", "model"]) if (f.elements[k]) f.elements[k].value = st[k] ?? "";
    f.elements.anonymize.checked = !!st.anonymize;
    f.elements.apiKey.value = Store.getApiKey();
    f.elements.rememberKey.checked = Store.isKeyRemembered();
  }
  $("#settings-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target, st = D().settings;
    st.inflation = +f.elements.inflation.value || 0;
    st.riskProfile = f.elements.riskProfile.value;
    st.monthlyExpense = +f.elements.monthlyExpense.value || 0;
    st.monthlySaving = +f.elements.monthlySaving.value || 0;
    st.age = +f.elements.age.value || null;
    st.horizon = +f.elements.horizon.value || null;
    st.model = f.elements.model.value;
    st.anonymize = f.elements.anonymize.checked;
    Store.setApiKey(f.elements.apiKey.value.trim(), f.elements.rememberKey.checked);
    Store.save(); refresh();
    $("#settings-saved").textContent = "Kaydedildi ✓"; setTimeout(() => ($("#settings-saved").textContent = ""), 2000);
  });

  $("#btn-export").addEventListener("click", () => {
    const blob = new Blob([Store.exportJSON()], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `servet-yedek-${Store.today()}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("#file-import").addEventListener("change", async (e) => {
    const file = e.target.files[0]; if (!file) return;
    if (!confirm("Mevcut verilerin yerine yedek yüklensin mi?")) { e.target.value = ""; return; }
    try { Store.importJSON(await file.text()); fillSettings(); refresh(); toast("Yedek yüklendi"); }
    catch (err) { alert("Yedek yüklenemedi: " + err.message); }
    e.target.value = "";
  });
  $("#btn-reset").addEventListener("click", () => {
    const msg = Drive.state.enabled
      ? "Tüm varlık, hedef ve geçmiş verileri bu cihazdan VE Google Drive'dan (dolayısıyla diğer cihazlarınızdan da) silinecek. Önce yedek almanız önerilir. Devam edilsin mi?"
      : "Tüm varlık, hedef ve geçmiş verileri kalıcı olarak silinecek. Önce yedek almanız önerilir. Devam edilsin mi?";
    if (confirm(msg)) {
      Store.reset(); fillSettings(); refresh(); toast("Veriler silindi");
    }
  });

  /* ---------- Google Drive ---------- */
  const STATUS = {
    off: ["", "Bağlı değil — veriler yalnızca bu cihazda."],
    idle: ["warn", "Bağlı — eşitleme bekleniyor."],
    syncing: ["busy", "Eşitleniyor…"],
    pending: ["busy", "Değişiklikler yükleniyor…"],
    ok: ["ok", "Eşitlendi"],
    auth: ["warn", "Google oturumu gerekli — eşitlemek için dokunun."],
    offline: ["warn", "Çevrimdışı — değişiklikler bağlantı gelince yüklenecek."],
    error: ["crit", "Eşitleme hatası"],
  };
  function renderDrive() {
    const st = Drive.status, ds = Drive.state, [dot, text] = STATUS[st.code] || STATUS.off;
    $("#drive-file").textContent = Drive.FILE_NAME;
    $("#drive-unsupported").hidden = Drive.supported();
    const fromConfig = !!(window.APP_CONFIG && APP_CONFIG.googleClientId);
    $("#drive-client-wrap").hidden = fromConfig || ds.enabled;
    if (!fromConfig && document.activeElement !== $("#drive-client")) $("#drive-client").value = Drive.clientId();
    $("#drive-dot").className = "dot " + dot;
    const last = ds.lastSync ? ` · Son eşitleme: ${new Date(ds.lastSync).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}` : "";
    $("#drive-status-text").textContent = (st.code === "error" && st.message ? `${text}: ${st.message}` : text) + (ds.enabled ? last : "");
    $("#drive-connect").hidden = ds.enabled && st.code !== "auth";
    $("#drive-connect").textContent = ds.enabled ? "Google ile oturum aç" : "Google Drive'a bağlan";
    $("#drive-sync").hidden = !ds.enabled;
    $("#drive-disconnect").hidden = !ds.enabled;
    // Her ekranda görünen küçük durum rozeti: yalnızca dikkat gerektiğinde
    const chip = $("#sync-chip");
    const attention = ds.enabled && ["auth", "error", "offline", "syncing", "pending"].includes(st.code);
    chip.hidden = !attention;
    if (attention) chip.innerHTML = `<span class="dot ${dot}"></span>${{ auth: "Drive: oturum aç", error: "Drive: hata", offline: "Çevrimdışı", syncing: "Eşitleniyor…", pending: "Kaydediliyor…" }[st.code]}`;
  }
  async function driveAction(fn) {
    try {
      const cid = $("#drive-client").value.trim();
      if (!$("#drive-client-wrap").hidden && cid) Drive.setClientId(cid);
      await fn();
      if (Drive.status.code === "ok") toast("Google Drive ile eşitlendi");
      else if (Drive.status.code === "error") toast("Eşitleme hatası: " + Drive.status.message);
    } catch (e) { alert(e.message); }
    renderDrive();
  }
  $("#drive-connect").addEventListener("click", () => driveAction(() => Drive.connect()));
  $("#drive-sync").addEventListener("click", () => driveAction(() => Drive.connect()));
  $("#sync-chip").addEventListener("click", () => driveAction(() => Drive.connect()));
  $("#drive-disconnect").addEventListener("click", () => {
    if (confirm("Google Drive bağlantısı kesilsin mi? Veriler bu cihazda ve Drive'da kalmaya devam eder; yalnızca eşitleme durur.")) { Drive.disconnect(); renderDrive(); }
  });
  Drive.onStatus(renderDrive);
  window.addEventListener("pawm:remote-data", () => { fillSettings(); refresh(); toast("Drive'daki güncel veriler yüklendi"); });

  /* ---------- Başlat ---------- */
  fillSettings();
  renderMaskBtn();
  refresh();
  Drive.init();
  renderDrive();
  const fromHash = () => { const v = location.hash.slice(1); if ($("#view-" + v)) show(v); };
  window.addEventListener("hashchange", fromHash);
  fromHash();
})();
