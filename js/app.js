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
    renderDashboard(); renderAssets(); renderGoals(); renderReport(); renderSaved(); renderAI();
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
    const fx = Rates.info;
    $("#dash-date").textContent = fx
      ? `${Fmt.date(new Date())} · TCMB ${Fmt.date(fx.tarih)}: $ ${Fmt.tlOnly(fx.USD.alis, 4).replace("₺", "").trim()} · € ${Fmt.tlOnly(fx.EUR.alis, 4).replace("₺", "").trim()}`
      : Fmt.date(new Date());
    const ccy = Fmt.ccy;
    $$("#ccy-seg button").forEach((b) => { b.classList.toggle("active", b.dataset.ccy === ccy); b.disabled = b.dataset.ccy !== "TRY" && !(Rates.rate(b.dataset.ccy) > 0); });
    const day = Calc.period(d.snapshots, 1, s, st.inflation, ccy);
    const month = Calc.period(d.snapshots, 30, s, st.inflation, ccy);
    const fire = d.goals.find((g) => g.kind === "fire") || d.goals[0];
    const fireR = fire ? Calc.goal(fire, s.total, st.inflation) : null;
    const tiles = [
      { label: "Toplam Varlık", value: Fmt.tl(s.total), sub: `${d.assets.length} varlık` },
      { label: "Kâr / Zarar", value: `<span class="${Fmt.cls(s.pl)}">${Fmt.tl(s.pl)}</span>`, sub: `<span class="${Fmt.cls(s.pl)}">${Fmt.pct(s.plPct)}</span> · maliyet ${Fmt.tl(s.cost)}` },
      { label: "Son 30 Gün", value: month && month.elapsedDays > 0 ? `<span class="${Fmt.cls(month.nominal)}">${Fmt.pct(month.nominal)}</span>` : "—", sub: month && month.elapsedDays > 0 ? (month.real != null ? `Reel: <span class="${Fmt.cls(month.real)}">${Fmt.pct(month.real)}</span>` : `${month.ccy} bazında`) + ` · ${month.elapsedDays} gün` : "Veri birikiyor" },
      { label: "Bugünkü Değişim", value: day && day.elapsedDays > 0 ? `<span class="${Fmt.cls(day.change)}">${Fmt.money(day.change)}</span>` : "—", sub: day && day.elapsedDays > 0 ? `${Fmt.pct(day.nominal)} · ${Fmt.date(day.from)}'den beri` : "İlk kayıt bugün" },
      fireR ? { label: fire.name, value: Fmt.pctPlain(fireR.progress, 0), sub: `Kalan: ${Fmt.months(fireR.monthsToTarget)}` } : { label: "Hedef", value: "—", sub: "Hedef ekleyin" },
    ];
    $("#dash-tiles").innerHTML = tiles.map((t) => `<div class="tile"><div class="label">${esc(t.label)}</div><div class="value">${t.value}</div><div class="sub">${t.sub}</div></div>`).join("");

    const alloc = Object.entries(s.byType).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
      .map(([k, v]) => ({ label: T[k]?.label || k, value: v, sub: `${d.assets.filter((a) => a.type === k).length} varlık` }));
    Charts.bars($("#dash-alloc"), alloc, s.total);

    // Geçmiş değerler her günün kendi TCMB kuruyla çevrilir
    const k = (x) => (ccy === "TRY" ? 1 : Rates.rateOn(ccy, x.date, x.fx));
    Charts.line($("#dash-history"), [
      { name: `Portföy değeri (${Fmt.symbol(ccy)})`, color: "var(--series-1)", points: d.snapshots.map((x) => ({ x: x.date, y: x.total / k(x) })) },
      { name: "Yatırılan maliyet", color: "var(--series-2)", dashed: true, points: d.snapshots.map((x) => ({ x: x.date, y: (x.cost || 0) / k(x) })) },
    ], { format: Fmt.money });

    $("#dash-goals").innerHTML = d.goals.length ? d.goals.map((g) => {
      const r = Calc.goal(g, s.total, st.inflation);
      return `<div class="goal-mini"><div class="top"><b>${esc(g.name)}</b><span class="num">${Fmt.pctPlain(r.progress, 0)}</span></div>
        <div class="progress"><span style="width:${r.progress * 100}%"></span></div>
        <div class="muted small">${Fmt.inCcy(r.current, r.cur)} / ${Fmt.inCcy(r.target, r.cur)} · ${Fmt.months(r.monthsToTarget)}${g.targetDate ? (r.onTrack ? " · yolunda" : " · hedef tarihin gerisinde") : ""}</div></div>`;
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
  $("#ccy-seg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ccy]"); if (!b || b.disabled) return;
    Fmt.setCcy(b.dataset.ccy); refresh();
  });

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
    const F = Store.FUND_CATEGORIES;
    const rows = list.map((a) => {
      const v = Calc.value(a), c = Calc.cost(a), pl = v - c; tv += v; tc += c;
      const besMode = Calc.isBes(a), polMode = Calc.isPolicy(a);
      const pol = polMode ? Calc.policy(a) : null;
      const lp = Calc.live(a);
      const priceTag = T[a.type]?.mode !== "adet" ? "" : lp ? ` · <span class="src-tag" title="Otomatik fiyat">${esc(lp.source)} ${Fmt.date(lp.date)}</span>`
        : Prices.expectsLive(a) ? ` · <span class="src-tag warn" title="Otomatik fiyat bulunamadı">elle (kod?)</span>` : a.manualPrice ? ` · <span class="src-tag">elle</span>` : "";
      const cashMode = T[a.type]?.mode === "para";
      const qty = T[a.type]?.mode === "adet" ? `${Fmt.num(a.quantity)} × ${Fmt.tl2(Calc.unitPrice(a))}${priceTag}`
        : cashMode ? (a.currency === "TRY" ? "Türk lirası" : `${fmtFx(a.quantity, a.currency === "XXX" ? "döviz" : a.currency)} × ${Fmt.tlOnly(Calc.unitPrice(a), 4)}`
            + (lp ? ` · <span class="src-tag" title="Otomatik kur">${esc(lp.source)} ${Fmt.date(lp.date)}</span>` : ` · <span class="src-tag">elle kur</span>`))
        : besMode ? [a.institution, Store.BES_CONTRACTS[a.contract], `${a.funds.length} fon`].filter(Boolean).map(esc).join(" · ")
        : polMode ? [esc(a.insurer || ""), `${pol.paid}/${pol.n} prim · ${fmtFx(pol.P, pol.cur)}/ay`,
            `vade ${pol.maturityDate ? Fmt.date(pol.maturityDate) : "—"} → ${fmtFx(pol.maturityFx, pol.cur)} (yıllık ${Fmt.pct(pol.irr, 1)} ${pol.cur})`,
            pol.deductionPct != null ? `${pol.policyYear}. yıl, çıkış kesintisi %${pol.deductionPct}` : "",
            `değer: ${BASIS_LABEL[pol.basis]}${pol.rate ? "" : " · kur girilmedi!"}`].filter(Boolean).join(" · ") : "";
      const noCost = besMode && !(Number(a.contribution) > 0);
      let html = `<tr class="${besMode ? "bes-head" : ""}">
        <td><b>${esc(a.name)}</b><div class="muted small">${qty}${a.note ? (qty ? " · " : "") + esc(a.note) : ""}</div></td>
        <td class="hide-sm"><span class="tag">${T[a.type]?.label || a.type}</span>${a.type === "fon" && F[a.category] ? ` <span class="tag">${F[a.category].label}</span>` : ""}</td>
        <td class="num">${Fmt.tl(v)}<div class="muted small">${Fmt.pctPlain(s.total ? v / s.total : 0)}</div></td>
        <td class="num hide-sm">${noCost ? `<span class="muted small">katkı girilmedi</span>` : Fmt.tl(c)}</td>
        <td class="num ${noCost ? "" : Fmt.cls(pl)}">${noCost ? "—" : Fmt.tl(pl)}<div class="small">${!noCost && c > 0 ? Fmt.pct(pl / c) : ""}</div></td>
        <td class="num hide-sm muted small">${Fmt.date(a.updatedAt)}</td>
        <td class="num"><div class="row-actions">${besMode || polMode ? `<button class="btn small" data-bes-ai="${a.id}" title="${polMode ? "Bu poliçe için AI değerlendirmesi" : "Bu BES hesabı için AI fon önerisi"}">✦ AI</button>` : ""}${T[a.type]?.mode === "adet" ? `<button class="btn small" data-trade="${a.id}" title="Alış veya satış ekle (adet ve ortalama maliyet otomatik hesaplanır)">± Al/Sat</button>`
          : cashMode ? `<button class="btn small" data-trade="${a.id}" title="Tutar ekle veya çıkar">± Ekle/Çıkar</button>` : ""}<button class="btn small" data-edit="${a.id}">Düzenle</button></div></td></tr>`;
      if (besMode) {
        const b = Calc.bes(a);
        html += a.funds.slice().sort((x, y) => Calc.fundValue(y) - Calc.fundValue(x)).map((f) => {
          const fv = Calc.fundValue(f), inc = Calc.fundIncluded(a, f);
          return `<tr class="fund-row${inc ? "" : " excluded"}">
            <td><span class="fund-code">${esc(f.code || "—")}</span> ${esc(f.name || "")}
              <div class="muted small">${Fmt.num(f.units)} pay × ₺${Fmt.num(Calc.fundPrice(f))}${Calc.fundLive(f) ? ` · <span class="src-tag">TEFAS ${Fmt.date(Calc.fundLive(f).date)}</span>` : Prices.loaded("funds") ? ` · <span class="src-tag warn">elle</span>` : ""}</div></td>
            <td class="hide-sm"><span class="tag ${f.sub === "devlet" ? "tag-state" : ""}">${Store.BES_SUBACCOUNTS[f.sub] || ""}</span> <span class="tag">${F[f.category]?.label || "Diğer"}</span></td>
            <td class="num">${Fmt.tl(fv)}<div class="muted small">${inc ? "hesabın " + Fmt.pctPlain(b.total ? fv / b.total : 0) : "toplama dahil değil"}</div></td>
            <td class="hide-sm"></td><td></td><td class="hide-sm"></td><td></td></tr>`;
        }).join("");
      }
      return html;
    }).join("");
    table.innerHTML = `<thead><tr><th>Varlık</th><th class="hide-sm">Tür</th><th class="num">Güncel Değer</th><th class="num hide-sm">Maliyet</th><th class="num">Kâr/Zarar</th><th class="num hide-sm">Güncelleme</th><th></th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td>Toplam</td><td class="hide-sm"></td><td class="num">${Fmt.tl(tv)}</td><td class="num hide-sm">${Fmt.tl(tc)}</td><td class="num ${Fmt.cls(tv - tc)}">${Fmt.tl(tv - tc)}</td><td class="hide-sm"></td><td></td></tr></tfoot>`;
  }
  $("#asset-table").addEventListener("click", (e) => {
    const b = e.target.closest("[data-edit]");
    if (b) {
      const a = D().assets.find((x) => x.id === b.dataset.edit);
      return a.type === "bes" ? besModal(a) : a.type === "sigorta" ? policyModal(a) : assetModal(a);
    }
    const tr = e.target.closest("[data-trade]");
    if (tr) return tradeModal(D().assets.find((x) => x.id === tr.dataset.trade));
    const ai = e.target.closest("[data-bes-ai]");
    if (ai) {
      const a = D().assets.find((x) => x.id === ai.dataset.besAi);
      const t = a.type === "sigorta" ? AI.TASKS.policy(a.name) : AI.TASKS.besAccount(a.name);
      show("ai"); runTask(t);
    }
  });
  $("#btn-add-asset").addEventListener("click", () => assetModal());

  /* ---------- Modal yardımcıları ---------- */
  const modal = $("#modal"), mform = $("#modal-form");
  function openModal(html, onSubmit) {
    mform.oninput = null; mform.onchange = null;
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

  /* Alış / satış: adet ve ağırlıklı ortalama maliyeti hesaplar, işlemi a.trades'e kaydeder */
  function tradeModal(a, side = "buy") {
    const held = +a.quantity || 0, avg = +a.unitCost || 0, cur = Calc.unitPrice(a);
    const today = new Date().toISOString().slice(0, 10);
    const recent = (a.trades || []).slice(-5).reverse();
    // Nakit/döviz: "adet" yerine para birimi tutarı, "fiyat" yerine kur; TL nakitte kur alanı yok (1)
    const cash = T[a.type]?.mode === "para", tl = cash && a.currency === "TRY";
    const cc = cash ? (a.currency === "XXX" ? "döviz" : a.currency) : "";
    const L = cash ? { title: "Ekle / Çıkar", buy: "+ Ekle", sell: "− Çıkar", qty: `Tutar (${cc})`, price: "Kur (TL)", avg: "ortalama kur", cur: "güncel kur", done: ["Eklendi", "Çıkarıldı"] }
      : { title: "Alış / Satış", buy: "+ Alış", sell: "− Satış", qty: "Adet", price: "Birim fiyat (TL)", avg: "ortalama maliyet", cur: "güncel fiyat", done: ["Alış kaydedildi", "Satış kaydedildi"] };
    const fq = (v) => (tl ? Fmt.tlOnly(v) : cash ? fmtFx(v, cc) : `${Fmt.num(v)} adet`);
    openModal(`
      <h2>${esc(a.name)} — ${L.title}</h2>
      <div class="full"><div class="seg" id="t-side" role="group" aria-label="İşlem türü">
        <button type="button" data-side="buy">${L.buy}</button><button type="button" data-side="sell">${L.sell}</button></div></div>
      <p class="hint full">Şu an: <b>${fq(held)}</b>${tl ? "" : ` · ${L.avg} <b>${Fmt.tlOnly(avg, cash ? 4 : 6)}</b> · ${L.cur} ${Fmt.tlOnly(cur, cash ? 4 : 6)}`}</p>
      <input type="hidden" name="side" id="t-side-val" value="${side}">
      <label${tl ? ` class="full"` : ""}>${L.qty}<input name="qty" id="t-qty" type="number" step="any" min="0" required></label>
      <label${tl ? " hidden" : ""}>${L.price}<input name="price" id="t-price" type="number" step="any" min="0" required value="${tl ? 1 : cur || ""}"></label>
      <label class="full">İşlem tarihi<input name="date" type="date" required value="${today}" max="${today}"></label>
      <p class="hint full" id="t-preview"></p>
      ${recent.length ? `<div class="full muted small"><b>Son işlemler:</b> ${recent.map((t) => `${Fmt.date(t.date)} ${t.side === "buy" ? "+" : "−"}${fq(t.qty)}${tl ? "" : ` × ${Fmt.tlOnly(t.price, cash ? 4 : 6)}`}`).join(" · ")}</div>` : ""}
      <div class="actions">${cancelBtn}<button class="btn primary" value="save">Kaydet</button></div>
    `, (fd) => {
      const q = +fd.qty, p = +fd.price, sell = fd.side === "sell";
      if (!(q > 0) || !(p >= 0)) { alert(cash ? "Tutarı girin" : "Adet ve fiyatı girin"); return false; }
      if (sell && q > held + 1e-9) { alert(`Elinizde ${fq(held)} var; daha fazlası ${cash ? "çıkarılamaz" : "satılamaz"}.`); return false; }
      const qty = sell ? Math.max(0, held - q) : held + q;
      // Satış ortalama maliyeti değiştirmez; alışta ağırlıklı ortalama
      const unitCost = sell ? avg : (held * avg + q * p) / qty;
      const trades = [...(a.trades || []), { date: fd.date, side: sell ? "sell" : "buy", qty: q, price: p }];
      Store.upsert("assets", { id: a.id, quantity: qty, unitCost, trades });
      refresh();
      toast(sell ? L.done[1] + (tl ? "" : ` · ${cash ? "kur" : "gerçekleşen"} kâr/zarar ${Fmt.tl(q * (p - avg))}`) : L.done[0]);
      if (sell && qty === 0 && confirm(`“${a.name}” ${cash ? "bakiyesi sıfırlandı" : "tamamen satıldı"}. Listeden kaldırılsın mı?`)) { Store.remove("assets", a.id); refresh(); }
    });
    const setSide = (s) => {
      $("#t-side-val").value = s;
      $$("#t-side button", mform).forEach((b) => { const on = b.dataset.side === s; b.classList.toggle("active", on); b.setAttribute("aria-pressed", on); });
      $("#t-qty").max = s === "sell" ? held : "";
      preview();
    };
    const preview = () => {
      const q = +$("#t-qty").value, p = +$("#t-price").value, sell = $("#t-side-val").value === "sell", out = $("#t-preview");
      if (!(q > 0)) { out.textContent = sell ? `En fazla ${fq(held)} ${cash ? "çıkarabilirsiniz" : "satabilirsiniz"}.` : cash ? (tl ? "Eklenen tutarı girin." : "Eklenen tutarı ve alış kurunu girin.") : "Aldığınız adedi ve alış fiyatını girin."; return; }
      if (sell) {
        if (q > held + 1e-9) { out.innerHTML = `<span class="neg">Elinizde ${fq(held)} var.</span>`; return; }
        const pl = q * (p - avg);
        out.innerHTML = tl ? `Sonra: <b>${fq(held - q)}</b>`
          : `Sonra: <b>${fq(held - q)}</b> · ${L.avg} değişmez (${Fmt.tlOnly(avg, cash ? 4 : 6)}) · ${cash ? "TL karşılığı" : "satış tutarı"} ${Fmt.tl(q * p)} · ${cash ? "kur" : "gerçekleşen"} kâr/zarar <b class="${Fmt.cls(pl)}">${Fmt.tl(pl)}</b>`
            + (cash ? "" : `<br><span class="muted">Satıştan gelen parayı nakit/mevduat varlığınıza eklemeyi unutmayın.</span>`);
      } else {
        const nq = held + q, na = (held * avg + q * p) / nq;
        out.innerHTML = tl ? `Sonra: <b>${fq(nq)}</b>`
          : `Sonra: <b>${fq(nq)}</b> · yeni ${L.avg} <b>${Fmt.tlOnly(na, cash ? 4 : 6)}</b> · ${cash ? "TL karşılığı" : "alış tutarı"} ${Fmt.tl(q * p)}`
            + (held > 0 && !(avg > 0) ? `<br><span class="neg">Mevcut ${L.avg} girilmemiş; yeni ortalama hatalı olur. Önce “Düzenle”den girin.</span>` : "");
      }
    };
    $("#t-side", mform).addEventListener("click", (e) => { const b = e.target.closest("[data-side]"); if (b) setSide(b.dataset.side); });
    mform.oninput = preview;
    setSide(side);
    $("#t-qty").focus();
  }

  function assetModal(a) {
    const edit = !!a;
    a = a || { type: "hisse", quantity: "", unitCost: "", unitPrice: "", name: "", note: "" };
    const typeOpts = Object.entries(T).map(([k, t]) => `<option value="${k}" ${k === a.type ? "selected" : ""}>${t.label}</option>`).join("");
    openModal(`
      <h2>${edit ? "Varlığı Düzenle" : "Yeni Varlık"}</h2>
      <label>Tür<select name="type" id="f-type">${typeOpts}</select></label>
      <label>Ad<input name="name" required value="${esc(a.name)}" placeholder="Örn: THYAO, Gram altın, USD"></label>
      <label class="full" id="f-cat-wrap">Fon kategorisi (risk hesabı için)
        <select name="category">${Object.entries(Store.FUND_CATEGORIES).filter(([k]) => !["baslangic", "katki"].includes(k))
          .map(([k, c]) => `<option value="${k}" ${k === (a.category || "diger") ? "selected" : ""}>${esc(c.label)} — risk ${c.risk}/4${c.hedge ? ", enflasyon korumalı" : ""}</option>`).join("")}</select></label>
      <label data-adet>Miktar / adet<input name="quantity" type="number" step="any" min="0" value="${a.quantity}"></label>
      <label data-adet>Ortalama alış fiyatı (TL)<input name="unitCost" type="number" step="any" min="0" value="${a.unitCost}"></label>
      <label id="f-code-wrap">Kod (fon / hisse)<input name="code" id="f-code" value="${esc(a.code || "")}" placeholder="Boşsa addan alınır, ör. SAS, THYAO" autocomplete="off"></label>
      <label id="f-gold-wrap">Altın türü<select name="goldType" id="f-gold">${Object.entries(Prices.GOLD_TYPES).map(([k, l]) => `<option value="${k}" ${k === (a.goldType || "GRA") ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
      <label data-adet class="full">Güncel birim fiyat (TL)<input name="unitPrice" id="f-price" type="number" step="any" min="0" value="${a.unitPrice}"></label>
      <label class="check full" id="f-manual-wrap"><input type="checkbox" name="manualPrice" id="f-manual" ${a.manualPrice ? "checked" : ""}> Fiyatı elle gir (otomatik güncellemeyi kapat)</label>
      <p class="hint" id="f-live"></p>
      <label data-para>Para birimi<select name="currency" id="f-cur"></select></label>
      <label data-para><span>Tutar (<span id="f-cur-lbl">TL</span>)</span><input name="amount" id="f-amount" type="number" step="any" min="0" value="${a.currency ? a.quantity : ""}"></label>
      <label data-para data-fx>Ortalama alış kuru (TL, isteğe bağlı)<input name="avgRate" type="number" step="any" min="0" value="${a.currency && a.currency !== "TRY" && +a.unitCost > 0 ? +(+a.unitCost).toFixed(4) : ""}" placeholder="Boşsa güncel kur"></label>
      <label data-para data-xxx>Güncel kur (TL)<input name="rateManual" type="number" step="any" min="0" value="${a.currency === "XXX" ? a.unitPrice || "" : ""}"></label>
      <p class="hint full" data-para id="f-cash-hint"></p>
      <label data-tutar>Yatırılan tutar / anapara (TL)<input name="costTotal" type="number" step="any" min="0" value="${edit ? Calc.cost(a) : ""}"></label>
      <label data-tutar>Güncel değer (TL)<input name="valueTotal" type="number" step="any" min="0" value="${edit ? Calc.value(a) : ""}"></label>
      <label class="full">Not (isteğe bağlı)<input name="note" value="${esc(a.note || "")}" placeholder="Örn: vade 3 ay, %45 faiz"></label>
      <div class="actions">${edit ? `<button class="btn danger" value="delete" formnovalidate>Sil</button><span class="spacer"></span>` : ""}${cancelBtn}<button class="btn primary" value="save">Kaydet</button></div>
    `, (fd, action) => {
      if (action === "delete") { if (confirm(`“${a.name}” silinsin mi?`)) { Store.remove("assets", a.id); refresh(); toast("Varlık silindi"); } return; }
      const mode = T[fd.type].mode;
      const item = { id: a.id, name: fd.name.trim(), type: fd.type, note: fd.note.trim(), category: fd.type === "fon" ? fd.category : undefined };
      if (mode === "adet") {
        Object.assign(item, { quantity: +fd.quantity || 0, unitCost: +fd.unitCost || 0, unitPrice: +fd.unitPrice || 0 });
        if (["fon", "hisse"].includes(fd.type)) item.code = fd.code.trim().toLocaleUpperCase("tr") || undefined;
        if (fd.type === "altin") item.goldType = fd.goldType;
        item.manualPrice = !!fd.manualPrice;
        // Otomatik fiyat varsa son bilinen fiyat olarak kaydedilir (kaynak erişilemezse yedek)
        const lp = Prices.forAsset(item);
        if (lp) item.unitPrice = lp.price;
      } else if (mode === "para") {
        const cur = fd.currency, rate = cur === "TRY" ? 1 : cur === "XXX" ? +fd.rateManual || 0 : Rates.rate(cur) || +a.unitPrice || 0;
        if (cur === "XXX" && !(rate > 0)) { alert("Güncel kuru girin"); return false; }
        if (!item.name) item.name = `${T[fd.type].label} ${cur === "XXX" ? "" : cur}`.trim();
        Object.assign(item, { currency: cur, quantity: +fd.amount || 0, unitPrice: rate, manualPrice: cur === "XXX",
          unitCost: cur === "TRY" ? 1 : +fd.avgRate > 0 ? +fd.avgRate : a.currency === cur && +a.unitCost > 0 ? +a.unitCost : rate });
      } else {
        Object.assign(item, { quantity: 1, unitCost: +fd.costTotal || 0, unitPrice: +fd.valueTotal || 0 });
      }
      if (!(item.quantity * item.unitPrice >= 0)) { alert("Geçerli değerler girin"); return false; }
      Store.upsert("assets", item); refresh(); toast(edit ? "Varlık güncellendi" : "Varlık eklendi");
    });
    const sync = () => {
      if (["bes", "sigorta"].includes($("#f-type").value) && !edit) {
        // BES hesapları ve sigorta poliçeleri kendi düzenleyicilerinde yönetilir
        const name = $("input[name=name]", mform).value, t = $("#f-type").value;
        modal.close(); (t === "bes" ? besModal : policyModal)(null, name); return;
      }
      const mode = T[$("#f-type").value].mode;
      const ft = $("#f-type").value;
      $("#f-cat-wrap").hidden = ft !== "fon";
      $("#f-code-wrap").hidden = !["fon", "hisse"].includes(ft);
      $("#f-gold-wrap").hidden = ft !== "altin";
      $("#f-manual-wrap").hidden = !["fon", "hisse", "altin"].includes(ft);
      liveHint();
      $$("[data-adet]", mform).forEach((l) => { l.hidden = mode !== "adet"; $("input", l).required = mode === "adet" && $("input", l).name !== "unitCost"; });
      $$("[data-tutar]", mform).forEach((l) => { l.hidden = mode !== "tutar"; $("input", l).required = mode === "tutar" && $("input", l).name === "valueTotal"; });
      // Nakit / döviz: para birimi + tutar; kur TCMB'den
      const sel = $("#f-cur"), curs = ft === "nakit" ? ["TRY"] : ["USD", "EUR", "XXX"];
      if (sel.dataset.for !== ft) {
        const want = sel.value || a.currency || curs[0];
        sel.innerHTML = curs.map((c) => `<option value="${c}">${CASH_LABEL[c]}</option>`).join("");
        sel.value = curs.includes(want) ? want : curs[0];
        sel.dataset.for = ft;
      }
      $$("[data-para]", mform).forEach((l) => (l.hidden = mode !== "para"));
      sel.closest("label").hidden = mode !== "para" || ft === "nakit"; // Nakit yalnızca TL: seçim yok
      $("#f-amount").required = mode === "para";
      $("input[name=name]", mform).required = mode !== "para";
      cashHint();
    };
    const CASH_LABEL = { TRY: "Türk lirası (TL)", USD: "ABD doları (USD)", EUR: "Euro (EUR)", XXX: "Diğer (kuru elle gir)" };
    function cashHint() {
      if (T[$("#f-type").value].mode !== "para") return;
      const cur = $("#f-cur").value, amt = +$("#f-amount").value || 0;
      $("#f-cur-lbl").textContent = cur === "TRY" ? "TL" : cur === "XXX" ? "döviz" : cur;
      $$("[data-fx]", mform).forEach((l) => (l.hidden = cur === "TRY"));
      $$("[data-xxx]", mform).forEach((l) => { l.hidden = cur !== "XXX"; $("input", l).required = cur === "XXX"; });
      const r = cur === "TRY" ? 1 : cur === "XXX" ? +$("input[name=rateManual]", mform).value || 0 : Rates.rate(cur);
      $("#f-cash-hint").innerHTML = cur === "TRY" ? (amt ? `Değer: <b>${Fmt.tlOnly(amt)}</b>` : "")
        : cur === "XXX" ? "Kuru siz giriyorsunuz; otomatik güncellenmez."
        : r > 0 ? `TCMB ${cur} alış kuru <b>${Fmt.tlOnly(r, 4)}</b>${Rates.info?.tarih ? ` (${Fmt.date(Rates.info.tarih)})` : ""}${amt ? ` · TL karşılığı <b>${Fmt.tlOnly(amt * r)}</b>` : ""}. Kur her gün kendiliğinden güncellenir.`
        : `<span class="neg">TCMB kuru henüz alınamadı</span>; internet bağlantısı gelince güncellenir.`;
    }
    $("#f-cur").addEventListener("change", cashHint);
    $("#f-amount").addEventListener("input", cashHint);
    $("input[name=rateManual]", mform).addEventListener("input", cashHint);
    function liveHint() {
      const ft = $("#f-type").value, hint = $("#f-live");
      if (!["fon", "hisse", "altin"].includes(ft)) { hint.textContent = ""; $("#f-price").readOnly = false; return; }
      const probe = { type: ft, name: $("input[name=name]", mform).value, code: $("#f-code").value.trim().toLocaleUpperCase("tr"), goldType: $("#f-gold").value, manualPrice: $("#f-manual").checked };
      const lp = Prices.forAsset(probe);
      $("#f-price").readOnly = !!lp;
      if (lp) { $("#f-price").value = lp.price; hint.innerHTML = `Otomatik fiyat: <b>${Fmt.tlOnly(lp.price, 6)}</b> — ${esc(lp.source)}, ${Fmt.date(lp.date)}${lp.code ? ` (${esc(lp.code)})` : ""}. Her gün kendiliğinden güncellenir.`; }
      else if (probe.manualPrice) hint.textContent = "Fiyatı siz giriyorsunuz; otomatik güncelleme kapalı.";
      else hint.innerHTML = Prices.loaded({ fon: "funds", hisse: "stocks", altin: "gold" }[ft])
        ? `<span class="neg">Bu ${ft === "altin" ? "tür" : "kod"} için otomatik fiyat bulunamadı.</span> ${ft === "altin" ? "" : "Kodu kontrol edin (fon: 3 harf, ör. SAS; hisse: BIST kodu, ör. THYAO)."} Bulunamazsa girdiğiniz fiyat kullanılır.`
        : "Otomatik fiyatlar henüz yüklenmedi (internet bağlantısı?). Girdiğiniz fiyat kullanılır.";
    }
    ["#f-code", "#f-gold", "#f-manual"].forEach((s) => $(s).addEventListener("input", liveHint));
    $("#f-manual").addEventListener("change", liveHint); $("#f-gold").addEventListener("change", liveHint);
    $("input[name=name]", mform).addEventListener("input", liveHint);
    $("#f-type").addEventListener("change", sync); sync();
  }

  /* ---------- BES hesabı (fon bazında) ---------- */
  function besModal(a, presetName = "") {
    const edit = !!a;
    const F = Store.FUND_CATEGORIES, SUB = Store.BES_SUBACCOUNTS, CON = Store.BES_CONTRACTS;
    a = a || { name: presetName, institution: "", contract: "bireysel", startDate: "", contribution: "", includeState: true, note: "", funds: [] };
    // Eski (tutar modundaki) BES kaydı: tek bir fon satırına dönüştürerek başla
    let funds = Array.isArray(a.funds) && a.funds.length ? a.funds.map((f) => ({ ...f }))
      : (edit && Calc.value(a) > 0 ? [{ id: Store.uid(), code: "", name: "Mevcut bakiye (fonlara ayırın)", sub: "serbest", category: "diger", units: 1, price: Calc.value(a) }] : []);
    if (!funds.length) funds.push({ id: Store.uid(), code: "", name: "", sub: "serbest", category: "baslangic", units: "", price: "" });
    if (edit && !Calc.isBes(a) && !a.contribution && Calc.cost(a) > 0) a = { ...a, contribution: Calc.cost(a) }; // eski kaydın maliyeti
    const opts = (obj, sel) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(typeof v === "string" ? v : v.label)}</option>`).join("");

    const fundRow = (f) => `
      <div class="fund-edit" data-fid="${f.id}">
        <div class="fe-top">
          <input data-f="code" placeholder="Kod" value="${esc(f.code || "")}" aria-label="Fon kodu">
          <input data-f="name" placeholder="Fon adı" value="${esc(f.name || "")}" aria-label="Fon adı">
          <button type="button" class="btn ghost small" data-remove-fund title="Fonu kaldır" aria-label="Fonu kaldır">✕</button>
        </div>
        <div class="fe-grid">
          <label>Alt hesap<select data-f="sub">${opts(SUB, f.sub)}</select></label>
          <label>Kategori<select data-f="category">${opts(F, f.category)}</select></label>
          <label>Pay adedi<input data-f="units" type="number" step="any" min="0" value="${f.units}"></label>
          <label>Birim fiyat (TL)<input data-f="price" type="number" step="any" min="0" value="${f.price}"></label>
        </div>
        <div class="fe-value muted small"></div>
      </div>`;

    openModal(`
      <h2>${edit ? "BES Hesabını Düzenle" : "Yeni BES Hesabı"}</h2>
      <label>Hesap adı<input name="name" required value="${esc(a.name)}" placeholder="Örn: Garanti OKS"></label>
      <label>Kurum<input name="institution" value="${esc(a.institution || "")}" placeholder="Örn: Garanti Emeklilik"></label>
      <label>Sözleşme türü<select name="contract">${opts(CON, a.contract)}</select></label>
      <label>Başlangıç tarihi<input name="startDate" type="date" value="${a.startDate || ""}"></label>
      <label class="full">Ödediğiniz toplam katkı payı (TL, isteğe bağlı)<input name="contribution" type="number" step="any" min="0" value="${a.contribution || ""}" placeholder="Kâr/zarar hesabı için — boşsa kâr/zarar gösterilmez"></label>
      <label class="check full"><input type="checkbox" name="includeState" ${a.includeState !== false ? "checked" : ""}> Devlet katkısını toplam varlığa dahil et</label>
      <div class="full fund-head"><b>Fonlar</b><span class="muted small" id="bes-total"></span></div>
      <div class="full fund-list" id="fund-list">${funds.map(fundRow).join("")}</div>
      <div class="full"><button type="button" class="btn small" id="add-fund">+ Fon ekle</button></div>
      <label class="full">Not (isteğe bağlı)<input name="note" value="${esc(a.note || "")}"></label>
      <div class="actions">${edit ? `<button class="btn danger" value="delete" formnovalidate>Sil</button><span class="spacer"></span>` : ""}${cancelBtn}<button class="btn primary" value="save">Kaydet</button></div>
    `, (fd, action) => {
      if (action === "delete") { if (confirm(`“${a.name}” BES hesabı ve tüm fonları silinsin mi?`)) { Store.remove("assets", a.id); refresh(); toast("BES hesabı silindi"); } return; }
      const list = readFunds().filter((f) => f.code || f.name || f.units || f.price);
      if (!list.length) { alert("En az bir fon girin."); return false; }
      if (list.some((f) => !(f.units > 0) || !(f.price > 0))) { alert("Her fon için pay adedi ve birim fiyat girin."); return false; }
      const item = {
        id: a.id, type: "bes", name: fd.name.trim(), institution: fd.institution.trim(), contract: fd.contract,
        startDate: fd.startDate || "", contribution: +fd.contribution || 0, includeState: !!fd.includeState,
        note: fd.note.trim(), funds: list.map((f) => ({ ...f, price: Calc.fundLive(f)?.price ?? f.price })), quantity: 1, unitCost: 0, unitPrice: 0,
      };
      Store.upsert("assets", item); refresh(); toast(edit ? "BES hesabı güncellendi" : "BES hesabı eklendi");
    });

    const box = $("#fund-list");
    function readFunds() {
      return $$(".fund-edit", box).map((row) => {
        const g = (k) => $(`[data-f=${k}]`, row).value;
        return { id: row.dataset.fid, code: g("code").trim().toUpperCase(), name: g("name").trim(), sub: g("sub"), category: g("category"), units: +g("units") || 0, price: +g("price") || 0 };
      });
    }
    function updateTotals() {
      const fs = readFunds();
      $$(".fund-edit", box).forEach((row, i) => {
        const l = Calc.fundLive(fs[i]);
        $(".fe-value", row).textContent = (l ? `TEFAS fiyatı ${Fmt.tlOnly(l.price, 6)} (${Fmt.date(l.date)}) · ` : "") + "Tutar: " + Fmt.tl2(Calc.fundValue(fs[i]));
      });
      const tmp = { type: "bes", funds: fs, includeState: $("input[name=includeState]", mform).checked };
      const b = Calc.bes(tmp);
      $("#bes-total").textContent = `Toplam ${Fmt.tl2(b.total)}${b.devlet ? ` (devlet katkısı ${Fmt.tl2(b.devlet)}${tmp.includeState ? "" : ", hariç"})` : ""}`;
    }
    box.addEventListener("input", updateTotals);
    $("input[name=includeState]", mform).addEventListener("change", updateTotals);
    box.addEventListener("click", (e) => {
      if (!e.target.closest("[data-remove-fund]")) return;
      if ($$(".fund-edit", box).length === 1) { alert("BES hesabında en az bir fon olmalı."); return; }
      e.target.closest(".fund-edit").remove(); updateTotals();
    });
    $("#add-fund").addEventListener("click", () => {
      box.insertAdjacentHTML("beforeend", fundRow({ id: Store.uid(), code: "", name: "", sub: "serbest", category: "diger", units: "", price: "" }));
      $(".fund-edit:last-child [data-f=code]", box).focus(); updateTotals();
    });
    updateTotals();
  }

  /* ---------- Birikimli hayat sigortası ---------- */
  const CURRENCIES = { USD: "USD", EUR: "EUR", TRY: "TL" };
  const BASIS_LABEL = { paid: "ödenen primler", surrender: "şirketin bildirdiği iştira", schedule: "kesinti tablosuna göre çıkış değeri" };
  const parseSchedule = (s) => String(s || "").split(/[,;\s]+/).map((x) => x.replace("%", "").trim()).filter((x) => x !== "" && isFinite(+x)).map(Number);
  const fmtFx = (v, cur) => (Fmt.masked ? `${cur} ••••` : `${new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format(v || 0)} ${CURRENCIES[cur] || cur}`);

  function policyModal(a, presetName = "") {
    const edit = !!a, st = D().settings;
    a = a || { name: presetName, insurer: "", product: "", startDate: "", termYears: 12, currency: "USD", monthlyPremium: "", bonusPct: 10, paidCountOverride: "", paidCountDate: "", surrenderSchedule: [], valueBasis: "surrender", surrenderValue: "", surrenderDate: "", paidTry: "", note: "" };
    const opts = Object.entries(CURRENCIES).map(([k, v]) => `<option value="${k}" ${k === a.currency ? "selected" : ""}>${v}</option>`).join("");
    openModal(`
      <h2>${edit ? "Sigorta Poliçesini Düzenle" : "Yeni Birikimli Hayat Sigortası"}</h2>
      <label>Poliçe adı<input name="name" required value="${esc(a.name)}" placeholder="Örn: QNB Hayat Poliçe 1"></label>
      <label>Sigorta şirketi<input name="insurer" value="${esc(a.insurer || "")}" placeholder="Örn: QNB Sigorta"></label>
      <label class="full">Ürün<input name="product" value="${esc(a.product || "")}" placeholder="Örn: Akıllı Hayat Sigortası Plus"></label>
      <label>Başlangıç tarihi (ilk prim)<input name="startDate" type="date" required value="${a.startDate || ""}"></label>
      <label>Vade (yıl)<input name="termYears" type="number" step="1" min="1" required value="${a.termYears}"></label>
      <label>Para birimi<select name="currency" id="p-cur">${opts}</select></label>
      <label>Aylık prim (poliçe para birimiyle)<input name="monthlyPremium" type="number" step="any" min="0" required value="${a.monthlyPremium}"></label>
      <label>Vade sonu ek ödeme (%)<input name="bonusPct" type="number" step="any" value="${a.bonusPct}"></label>
      <div id="p-rate-wrap" class="small muted" style="align-self:end;padding-bottom:10px"></div>
      <label>Ödenen prim sayısı (boşsa otomatik)<input name="paidCountOverride" type="number" step="1" min="0" value="${a.paidCountOverride || ""}" placeholder="Başlangıçtan bugüne"></label>
      <label>…şu tarih itibarıyla<input name="paidCountDate" type="date" value="${a.paidCountDate || ""}"></label>
      <p class="hint">Prim sayısını elle girerseniz bu tarihten sonra her ay otomatik bir prim eklenir.</p>
      <label class="full">Erken çıkış kesinti oranları (%; poliçe yılı sırasıyla, son değer sonraki yıllar için)
        <input name="surrenderSchedule" value="${(a.surrenderSchedule || []).join(", ")}" placeholder="Örn: 100, 50, 45, 40, 35, 30, 25, 20, 15, 10, 0"></label>
      <label>Portföyde değerleme
        <select name="valueBasis">
          <option value="surrender" ${a.valueBasis !== "paid" ? "selected" : ""}>Erken çıkış (iştira) değeri</option>
          <option value="paid" ${a.valueBasis === "paid" ? "selected" : ""}>Ödenen primler</option>
        </select></label>
      <label>Ödediğiniz toplam TL (isteğe bağlı)<input name="paidTry" type="number" step="any" min="0" value="${a.paidTry || ""}" placeholder="Kâr/zarar için"></label>
      <label>Şirketin bildirdiği iştira değeri<input name="surrenderValue" type="number" step="any" min="0" value="${a.surrenderValue || ""}" placeholder="Boşsa kesinti tablosundan"></label>
      <label>İştira değeri tarihi<input name="surrenderDate" type="date" value="${a.surrenderDate || ""}"></label>
      <div class="full policy-preview" id="p-preview"></div>
      <label class="full">Not (isteğe bağlı)<input name="note" value="${esc(a.note || "")}"></label>
      <div class="actions">${edit ? `<button class="btn danger" value="delete" formnovalidate>Sil</button><span class="spacer"></span>` : ""}${cancelBtn}<button class="btn primary" value="save">Kaydet</button></div>
    `, (fd, action) => {
      if (action === "delete") { if (confirm(`“${a.name}” poliçesi silinsin mi?`)) { Store.remove("assets", a.id); refresh(); toast("Poliçe silindi"); } return; }
      const item = {
        id: a.id, type: "sigorta", name: fd.name.trim(), insurer: fd.insurer.trim(), product: fd.product.trim(), startDate: fd.startDate,
        termYears: +fd.termYears || 0, currency: fd.currency, monthlyPremium: +fd.monthlyPremium || 0, bonusPct: +fd.bonusPct || 0,
        paidCountOverride: +fd.paidCountOverride || 0, paidCountDate: fd.paidCountOverride ? (fd.paidCountDate || Store.today()) : "",
        surrenderSchedule: parseSchedule(fd.surrenderSchedule), valueBasis: fd.valueBasis, paidTry: +fd.paidTry || 0,
        surrenderValue: +fd.surrenderValue || 0, surrenderDate: fd.surrenderDate || "", note: fd.note.trim(),
        quantity: 1, unitCost: 0, unitPrice: 0,
      };
      Store.upsert("assets", item); fillSettings(); refresh(); toast(edit ? "Poliçe güncellendi" : "Poliçe eklendi");
    });
    const preview = () => {
      const g = (n) => $(`[name=${n}]`, mform).value;
      const cur = g("currency");
      $("#p-rate-wrap").hidden = cur === "TRY";
      const tmp = { startDate: g("startDate"), termYears: +g("termYears"), currency: cur, monthlyPremium: +g("monthlyPremium"), bonusPct: +g("bonusPct"),
        paidCountOverride: +g("paidCountOverride"), paidCountDate: g("paidCountDate"), surrenderValue: +g("surrenderValue"),
        surrenderSchedule: parseSchedule(g("surrenderSchedule")), valueBasis: g("valueBasis") };
      const rate = cur === "TRY" ? 1 : Calc.fxRate(cur);
      $("#p-rate-wrap").textContent = cur === "TRY" ? "" : rate > 0
        ? `TCMB ${cur} kuru: ${Fmt.tlOnly(rate, 4)}${Rates.info ? ` (${Fmt.date(Rates.info.tarih)})` : ""}`
        : `TCMB ${cur} kuru alınamadı`;
      const p = Calc.policy(tmp);
      const tl = (v) => Fmt.tl(v * rate); // seçili gösterim para biriminde
      $("#p-preview").innerHTML = !tmp.monthlyPremium || !tmp.termYears ? `<span class="muted small">Aylık prim ve vadeyi girince özet burada görünür.</span>` : `
        <div class="goal-stats">
          <div><span>Ödenen prim</span><b>${p.paid} / ${p.n} ay</b></div>
          <div><span>Ödenen toplam</span><b>${fmtFx(p.paidFx, cur)}</b> <span class="muted">≈ ${tl(p.paidFx)}</span></div>
          <div><span>Vade tarihi</span><b>${p.maturityDate ? Fmt.date(p.maturityDate) : "—"}</b></div>
          <div><span>Vadede alınacak</span><b>${fmtFx(p.maturityFx, cur)}</b> <span class="muted">≈ ${tl(p.maturityFx)} (bugünkü kurla)</span></div>
          <div><span>Yıllık getiri (${CURRENCIES[cur]} bazında)</span><b>${Fmt.pct(p.irr, 2)}</b></div>
          <div><span>Erken çıkış değeri${p.deductionPct != null ? ` (${p.policyYear}. yıl, %${p.deductionPct} kesinti)` : ""}</span><b>${p.surrender != null ? fmtFx(p.surrender, cur) : "—"}</b>${p.surrender != null ? ` <span class="muted">≈ ${tl(p.surrender)}</span>` : ""}</div>
          <div><span>Kesintinin düşeceği tarih</span><b>${p.nextDrop ? `${Fmt.date(p.nextDrop.date)} → %${p.nextDrop.pct}` : "—"}</b></div>
          <div><span>Portföye yansıyan değer</span><b>${tl(p.valueFx)}</b> <span class="muted">(${BASIS_LABEL[p.basis]})</span></div>
        </div>`;
    };
    mform.oninput = preview; mform.onchange = preview; preview();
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
      const r = Calc.goal(g, s.total, st.inflation), m = (v) => Fmt.inCcy(v, r.cur);
      const dateBlock = g.targetDate ? `
        <div><span>Hedef tarih</span><b>${Fmt.date(g.targetDate)}</b></div>
        <div><span>Gerekli aylık yatırım</span><b class="${r.requiredMonthly > r.monthly ? "neg" : "pos"}">${m(r.requiredMonthly)}</b></div>
        <div><span>Tarihte tahmini değer (reel)</span><b>${m(r.projectedAtDate)}</b></div>
        <div><span>Hedefin nominal karşılığı</span><b>${m(r.nominalTargetAtDate)}</b></div>` : "";
      return `<div class="card">
        <div class="chat-head"><div><span class="tag">${KIND[g.kind]}</span> <span class="tag">${r.cur}</span><h2 style="margin:6px 0 0">${esc(g.name)}</h2></div><button class="btn small" data-goal="${g.id}">Düzenle</button></div>
        <div class="progress" style="margin-top:12px"><span style="width:${r.progress * 100}%"></span></div>
        <div class="small"><b>${Fmt.pctPlain(r.progress, 1)}</b> · ${m(r.current)} / ${m(r.target)}${r.cur !== "TRY" && r.rate > 0 && g.useWholePortfolio ? ` <span class="muted">(portföy TCMB ${r.cur} kuruyla çevrildi)</span>` : ""}</div>
        ${r.noRate ? `<p class="small neg">TCMB ${r.cur} kuru alınamadı; mevcut birikim hesaplanamıyor.</p>` : ""}
        <div class="goal-stats">
          <div><span>Hedefe kalan süre</span><b>${Fmt.months(r.monthsToTarget)}</b></div>
          <div><span>Tahmini ulaşma</span><b>${r.reachDate ? Fmt.date(r.reachDate) : "—"}</b></div>
          <div><span>Aylık katkı</span><b>${m(r.monthly)}</b></div>
          <div><span>Reel getiri varsayımı</span><b>${Fmt.pct(r.real)}</b> <span class="muted">(nominal %${g.expectedReturn}, ${r.cur} enflasyonu %${+(r.infl * 100).toFixed(1)})</span></div>
          ${g.kind !== "savings" ? `<div><span>Yıllık harcama / çekim oranı</span><b>${m(g.annualExpense)} / %${g.swr}</b></div>` : ""}
          ${dateBlock}
        </div>
        ${g.targetDate && !r.onTrack ? `<p class="small neg" style="margin:10px 0 0">Mevcut katkıyla hedef tarihte ulaşılamıyor; aylık katkıyı ${m(r.requiredMonthly)} seviyesine çıkarmak veya tarihi ertelemek gerekebilir.</p>` : ""}
      </div>`;
    }).join("");
  }
  $("#goal-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-goal]");
    if (b) goalModal(D().goals.find((g) => g.id === b.dataset.goal));
  });

  function goalModal(g) {
    const edit = !!g, st = D().settings;
    g = g || { kind: "fire", name: "Finansal özgürlük", currency: "TRY", fxInflation: 2.5, annualExpense: "", swr: 4, target: "", targetDate: "", useWholePortfolio: true, currentAmount: "", monthly: st.monthlySaving || "", expectedReturn: Math.max(st.inflation + 5, 10) };
    const curOpts = [["TRY", "TL (₺)"], ["USD", "ABD doları ($)"], ["EUR", "Euro (€)"]]
      .map(([k, l]) => `<option value="${k}" ${k === (g.currency || "TRY") ? "selected" : ""}>${l}</option>`).join("");
    openModal(`
      <h2>${edit ? "Hedefi Düzenle" : "Yeni Hedef"}</h2>
      <label>Hedef tipi<select name="kind" id="g-kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}" ${k === g.kind ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label>Hedef adı<input name="name" required value="${esc(g.name)}"></label>
      <label>Hedef para birimi<select name="currency" id="g-cur">${curOpts}</select></label>
      <label id="g-fxinfl">Döviz enflasyonu (%/yıl)<input name="fxInflation" type="number" step="0.1" value="${g.fxInflation ?? 2.5}"></label>
      <label id="g-infl">Enflasyon varsayımı<input disabled value="%${st.inflation} (Ayarlar)"></label>
      <p class="hint" id="g-cur-hint"></p>
      <label data-k="fire">Yıllık harcama — bugünün parasıyla (<span data-cur></span>)<input name="annualExpense" type="number" step="any" min="0" value="${g.annualExpense}"></label>
      <label data-k="fire">Güvenli çekim oranı (%)<input name="swr" type="number" step="0.1" min="0.5" max="15" value="${g.swr}"></label>
      <p class="hint" data-k="fire">Hedef birikim = yıllık harcama ÷ çekim oranı (ör. %4 → 25 kat).</p>
      <label data-k="savings" class="full">Hedef tutar — bugünün parasıyla (<span data-cur></span>)<input name="target" type="number" step="any" min="0" value="${g.target}"></label>
      <label>Hedef tarih (isteğe bağlı)<input name="targetDate" type="date" value="${g.targetDate || ""}"></label>
      <label>Aylık yatırım (<span data-cur></span>)<input name="monthly" type="number" step="any" min="0" value="${g.monthly}"></label>
      <label class="full">Beklenen yıllık nominal getiri (%, <span data-cur></span> bazında)<input name="expectedReturn" type="number" step="0.1" required value="${g.expectedReturn}"></label>
      <label class="check full"><input type="checkbox" name="useWholePortfolio" id="g-whole" ${g.useWholePortfolio ? "checked" : ""}> Mevcut birikim olarak tüm portföyü kullan</label>
      <label class="full" id="g-current">Bu hedefe ayrılan mevcut birikim (<span data-cur></span>)<input name="currentAmount" type="number" step="any" min="0" value="${g.currentAmount}"></label>
      <div class="actions">${edit ? `<button class="btn danger" value="delete" formnovalidate>Sil</button><span class="spacer"></span>` : ""}${cancelBtn}<button class="btn primary" value="save">Kaydet</button></div>
    `, (fd, action) => {
      if (action === "delete") { if (confirm("Hedef silinsin mi?")) { Store.remove("goals", g.id); refresh(); } return; }
      const item = {
        id: g.id, kind: fd.kind, name: fd.name.trim(), annualExpense: +fd.annualExpense || 0, swr: +fd.swr || 4,
        target: +fd.target || 0, targetDate: fd.targetDate || "", monthly: +fd.monthly || 0, expectedReturn: +fd.expectedReturn || 0,
        useWholePortfolio: !!fd.useWholePortfolio, currentAmount: +fd.currentAmount || 0,
        currency: fd.currency || "TRY", fxInflation: fd.currency !== "TRY" && fd.fxInflation !== "" ? +fd.fxInflation : 2.5,
      };
      if (item.kind === "savings" ? !item.target : !item.annualExpense) { alert("Hedef tutarı veya yıllık harcamayı girin."); return false; }
      Store.upsert("goals", item); refresh(); toast("Hedef kaydedildi");
    });
    const sync = () => {
      const k = $("#g-kind").value;
      $$("[data-k]", mform).forEach((el) => (el.hidden = (el.dataset.k === "fire") !== (k !== "savings")));
      $("#g-current").hidden = $("#g-whole").checked;
      const cur = $("#g-cur").value, rate = Rates.rate(cur);
      $$("[data-cur]", mform).forEach((el) => (el.textContent = cur === "TRY" ? "TL" : cur));
      $("#g-fxinfl").hidden = cur === "TRY"; $("#g-infl").hidden = cur !== "TRY";
      $("#g-cur-hint").textContent = cur === "TRY" ? "" : rate > 0
        ? `Tutarlar ${cur} cinsinden. "Tüm portföy" seçiliyse portföy TCMB kuruyla (${Fmt.tlOnly(rate, 4)}) ${cur}'ye çevrilir; getiri ve enflasyon ${cur} bazında girilmeli.`
        : `TCMB ${cur} kuru şu an alınamadı; mevcut portföy ${cur}'ye çevrilemez.`;
    };
    $("#g-kind").addEventListener("change", sync); $("#g-whole").addEventListener("change", sync); $("#g-cur").addEventListener("change", sync); sync();
  }

  /* ---------- AI Danışman ---------- */
  let chat = []; // {role, content} — yalnızca bellekte tutulur
  let chatCtx;   // geçerli konunun bağlam seçenekleri (ör. {type:"hisse"})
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

  /* Görev çalıştır: sohbetin ilk mesajına güncel portföy verisi eklenir.
     fresh: yeni konu başlatır (önceki sohbet bağlamı silinir, görünen geçmiş kalır).
     ctx: bağlam seçenekleri (ör. {type:"hisse"} → yalnızca o tür, hedefsiz). */
  async function ask(userText, { title, web = false, save = true, target, fresh = false, ctx } = {}) {
    if (busy) return;
    if (fresh || target) {
      chat = []; chatCtx = ctx;
      if (!target && log.children.length) log.insertAdjacentHTML("beforeend", `<div class="chat-sep"><span>Yeni konu</span></div>`);
    } else if (chat.length) ctx = chatCtx;   // takip sorusu: konunun bağlamı ve sistem istemi korunur
    else chatCtx = ctx;
    if (!Store.getApiKey()) return manualAsk(userText, { title, web, target, ctx });
    setBusy(true);
    const firstTurn = chat.length === 0;
    const content = (firstTurn ? AI.contextMessage(ctx) + "\n\n" : "") + userText;
    chat.push({ role: "user", content });
    if (!target) addBubble("user", esc(title || userText));
    const out = target || addBubble("assistant", `<div class="md typing">Düşünüyor…</div>`);
    const body = target || $(".md", out);
    if (target) { body.classList.add("typing"); body.textContent = "Düşünüyor…"; }
    try {
      const res = await AI.run(chat, { web, ctx, onText: (t) => { body.innerHTML = renderMarkdown(t); log.scrollTop = log.scrollHeight; } });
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
      // Ağ/kurum engeli vb. bağlantı hatasında Claude.ai yolunu öner
      if (isConnectionError(err)) {
        const host = document.createElement("div");
        body.after(host);
        manualPanel(host, AI.manualPrompt(userText, { web, ctx }), title || userText.slice(0, 60), web);
      }
    } finally { setBusy(false); }
  }

  /* Hazır görev (TASKS öğesi): her zaman yeni konu olarak, sohbet kutusuna kaydırarak çalışır */
  function runTask(t) {
    $("#ai-chat").scrollIntoView({ behavior: "smooth", block: "start" });
    return ask(t.prompt, { title: t.title, web: !!t.web, ctx: t.ctx, fresh: true });
  }

  function isConnectionError(err) {
    return err?.name === "APIConnectionError" || err?.name === "APIConnectionTimeoutError" || (err?.name === "TypeError" && /fetch|import|network/i.test(err.message || ""));
  }

  /* ---------- API anahtarı olmadan: Claude.ai'ye kopyala-yapıştır ---------- */
  function manualAsk(userText, { title, web = false, target, ctx } = {}) {
    const prompt = AI.manualPrompt(userText, { web, ctx });
    let host = target;
    if (!host) {
      addBubble("user", esc(title || userText));
      host = addBubble("assistant", `<div class="manual"></div>`).firstElementChild;
    }
    manualPanel(host, prompt, title || userText.slice(0, 60), web);
  }

  /* Panoya kopyala: önce eşzamanlı yöntem (açılır pencereden önce, kullanıcı hareketi içinde), olmazsa Clipboard API */
  function copyText(text) {
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0";
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (_) {}
    ta.remove();
    if (ok) return Promise.resolve(true);
    return navigator.clipboard ? navigator.clipboard.writeText(text).then(() => true, () => false) : Promise.resolve(false);
  }

  function manualPanel(el, prompt, title, web) {
    el.classList.remove("typing", "md");
    el.classList.add("manual");
    const anon = !!D().settings.anonymize;
    el.innerHTML = `
      <p><strong>API anahtarı olmadan kullanım (Claude.ai):</strong> talimatlar ve güncel portföy özetinizle istem hazır. Kopyalayıp Claude.ai'de yeni sohbete yapıştırın ve gönderin.</p>
      <div class="chips">
        <button type="button" class="btn primary small" data-m-open>Kopyala ve Claude.ai'de aç</button>
        <button type="button" class="btn ghost small" data-m-copy>Yalnızca kopyala</button>
      </div>
      ${web ? `<p class="small muted">Bu görev güncel piyasa verisi istiyor; Claude.ai'de web aramasının açık olduğundan emin olun.</p>` : ""}
      <details class="small"><summary>İstemi göster (${prompt.length.toLocaleString("tr-TR")} karakter)</summary>
        <textarea readonly rows="6" class="manual-prompt"></textarea></details>
      <details class="small"><summary>Claude'un yanıtını buraya yapıştırıp kaydet</summary>
        <textarea rows="5" class="manual-answer" placeholder="Claude.ai'deki yanıtı kopyalayıp buraya yapıştırın…"></textarea>
        <button type="button" class="btn small" data-m-save>Yanıtı kaydet</button></details>
      <p class="small muted">Portföy özetiniz Claude.ai sohbet geçmişinize kaydedilir${anon ? " (varlık isimleri gizli)" : "; isterseniz Ayarlar'dan varlık isimlerini gizleyin"}. Ayarlar'a API anahtarı girerseniz analizler doğrudan burada çalışır.</p>`;
    $(".manual-prompt", el).value = prompt;
    const copied = (ok) => toast(ok ? "İstem panoya kopyalandı" : "Kopyalanamadı; \"İstemi göster\"den elle kopyalayın");
    $("[data-m-copy]", el).onclick = () => copyText(prompt).then(copied);
    $("[data-m-open]", el).onclick = () => {
      const p = copyText(prompt);
      window.open(AI.CLAUDE_WEB_URL, "_blank", "noopener");
      p.then(copied);
    };
    $("[data-m-save]", el).onclick = () => {
      const answer = $(".manual-answer", el).value.trim();
      if (!answer) { toast("Önce yanıtı yapıştırın"); return; }
      Store.addAiNote({ kind: "chat", title, content: answer });
      renderSaved(); renderDashboard(); toast("AI notu kaydedildi");
      el.classList.remove("manual"); el.classList.add("md");
      el.innerHTML = renderMarkdown(answer) + `<p class="small muted">Claude.ai yanıtı · kaydedildi</p>`;
    };
  }

  function friendlyError(err) {
    const status = err?.status;
    if (status === 401) return "API anahtarı geçersiz. Ayarlar'dan kontrol edin.";
    if (status === 429) return "İstek sınırına ulaşıldı. Biraz sonra tekrar deneyin.";
    if (status === 529 || status >= 500) return "Anthropic API şu an yoğun. Biraz sonra tekrar deneyin.";
    if (err?.name === "TypeError" && /import|fetch/i.test(err.message)) return "AI kütüphanesi yüklenemedi; internet bağlantınızı kontrol edin.";
    return err?.message || String(err);
  }

  /* ---- Dört ana işlem ---- */
  const RISK_LABEL = { muhafazakar: "Muhafazakâr", dengeli: "Dengeli", agresif: "Agresif" };
  function renderAI() {
    const st = D().settings, s = S(), T = Store.ASSET_TYPES;
    const risk = RISK_LABEL[st.riskProfile] || st.riskProfile || "—";
    $("#ai-profile").innerHTML = `Risk profili: <b>${esc(risk)}</b> · Yatırım ufku: <b>${st.horizon ? st.horizon + " yıl" : "—"}</b> · <a href="#settings" data-go="settings">değiştir</a>`;
    const held = Object.entries(s.byType).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    $("#ai-types").innerHTML = held.length
      ? held.map(([k, v]) => `<button class="btn" type="button" data-type="${k}">${esc(T[k]?.label || k)} <span class="muted">%${Math.round((v / (s.total || 1)) * 100)}</span></button>`).join("")
      : `<span class="muted small">Henüz varlık yok.</span>`;
    const heldSet = new Set(held.map(([k]) => k));
    $("#ai-type-other").innerHTML = `<option value="">Seçin…</option>` +
      Object.entries(T).filter(([k]) => !heldSet.has(k) && k !== "diger").map(([k, t]) => `<option value="${k}">${esc(t.label)}</option>`).join("");
  }

  function openPanel(name) {
    $$(".ai-action[aria-expanded]").forEach((b) => {
      const open = b.dataset.act === name && b.getAttribute("aria-expanded") !== "true";
      b.setAttribute("aria-expanded", open); b.classList.toggle("active", open);
      $("#ai-panel-" + b.dataset.act).hidden = !open;
      if (open) { const f = $("input, button", $("#ai-panel-" + b.dataset.act)); f && f.focus(); }
    });
  }
  const hasAssets = () => { if (D().assets.length) return true; toast("Önce Varlıklar sayfasından varlık ekleyin"); return false; };

  $$(".ai-action").forEach((b) => b.addEventListener("click", () => {
    const act = b.dataset.act;
    if (act === "invest" || act === "type") return openPanel(act);
    openPanel(null);
    if (hasAssets()) runTask(AI.TASKS[act]);
  }));

  $("#invest-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const amount = +$("#inv-amount").value, cur = $("#inv-cur").value;
    if (!(amount > 0)) return;
    const rate = cur === "TRY" ? 1 : Rates.rate(cur);
    if (!(rate > 0)) { toast(`TCMB ${cur} kuru alınamadı`); return; }
    runTask(AI.TASKS.invest({ amount, cur, tl: amount * rate, note: $("#inv-note").value.trim() }));
  });

  function typeTask(k) {
    const held = D().assets.some((a) => a.type === k && Calc.value(a) > 0);
    runTask(AI.TASKS.type(k, Store.ASSET_TYPES[k]?.label || k, held));
  }
  $("#ai-types").addEventListener("click", (e) => { const b = e.target.closest("[data-type]"); if (b) typeTask(b.dataset.type); });
  $("#ai-type-other").addEventListener("change", (e) => { const k = e.target.value; e.target.value = ""; if (k) typeTask(k); });

  /* ---- Sohbet ve hazır kartlar ---- */
  $("#ai-presets").innerHTML = AI.PRESETS.map((p) => `<button class="btn small" type="button" data-preset="${p.id}">${esc(p.label)}</button>`).join("");
  $("#ai-presets").addEventListener("click", (e) => {
    const b = e.target.closest("[data-preset]"); if (!b) return;
    const p = AI.PRESETS.find((x) => x.id === b.dataset.preset);
    if (p.fill) {
      // Kullanıcının tamamlayacağı soru: kutuya yaz, imleci sona koy
      const inp = $("#chat-input");
      inp.value = p.fill; $("#chat-web").checked = !!p.web;
      inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
      return;
    }
    runTask({ title: p.label, prompt: p.prompt, web: !!p.web });
  });

  $("#chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = $("#chat-input").value.trim(); if (!q) return;
    $("#chat-input").value = "";
    ask(q, { save: false, web: $("#chat-web").checked });
  });
  $("#chat-clear").addEventListener("click", () => { chat = []; chatCtx = undefined; log.innerHTML = ""; });

  /* ---------- Raporlar ---------- */
  let reportDays = 1;
  const PERIOD_LABEL = { 1: "Günlük", 7: "Haftalık", 30: "Aylık" };
  $$("#report-period button").forEach((b) => b.addEventListener("click", () => {
    $$("#report-period button").forEach((x) => x.classList.toggle("active", x === b));
    reportDays = +b.dataset.p; $("#report-ai-out").innerHTML = ""; renderReport();
  }));

  function reportMarkdown() {
    const d = D(), s = S(), st = d.settings;
    const p = Calc.period(d.snapshots, reportDays, s, st.inflation, Fmt.ccy);
    const label = PERIOD_LABEL[reportDays];
    const hasTypeHistory = !!(p && p.elapsedDays > 0 && p.past.byType && Object.keys(p.past.byType).length);
    const lines = [`# ${label} Finansal Durum Raporu — ${Fmt.date(new Date())}`, ""];
    lines.push(`## Özet`,
      `- Toplam varlık: **${Fmt.tl(s.total)}**`,
      `- Toplam maliyet: ${Fmt.tl(s.cost)} · Kâr/zarar: **${Fmt.tl(s.pl)} (${Fmt.pct(s.plPct)})**`);
    if (p && p.elapsedDays > 0) {
      lines.push(`- Dönem (${Fmt.date(p.from)} → bugün, ${p.elapsedDays} gün): ${Fmt.money(p.change)} (${Fmt.pct(p.nominal)})${p.real != null ? `, reel ${Fmt.pct(p.real)}` : ` — ${p.ccy} bazında`}`,
        `  - Yeni yatırım/çekim etkisi: ${Fmt.money(p.costChange)} · Piyasa etkisi: ${Fmt.money(p.market)}`);
    } else lines.push(`- Dönem karşılaştırması için yeterli geçmiş veri yok (ilk kayıt: ${d.snapshots[0] ? Fmt.date(d.snapshots[0].date) : "bugün"}).`);
    lines.push("", `## Varlık Dağılımı`, `| Tür | Değer | Pay |${hasTypeHistory ? " Dönem değişimi |" : ""}`, `|---|---|---|${hasTypeHistory ? "---|" : ""}`);
    for (const [k, v] of Object.entries(s.byType).sort((a, b) => b[1] - a[1])) {
      const prev = p?.past?.byType?.[k] || 0;
      lines.push(`| ${T[k]?.label || k} | ${Fmt.tl(v)} | ${Fmt.pctPlain(s.total ? v / s.total : 0)} |${hasTypeHistory ? ` ${Fmt.tl(v - prev)} |` : ""}`);
    }
    const besAccounts = d.assets.filter(Calc.isBes);
    if (besAccounts.length) {
      lines.push("", `## BES Hesapları`);
      for (const a of besAccounts) {
        const b = Calc.bes(a);
        lines.push(`- **${a.name}**${a.institution ? ` (${a.institution})` : ""}: ${Fmt.tl(b.total)} — serbest ${Fmt.tl(b.serbest)}, devlet katkısı ${Fmt.tl(b.devlet)}${a.includeState === false ? " (toplama dahil değil)" : ""}`);
        a.funds.slice().sort((x, y) => Calc.fundValue(y) - Calc.fundValue(x)).forEach((f) =>
          lines.push(`  - ${f.code || ""} ${f.name || ""} · ${Store.FUND_CATEGORIES[f.category]?.label || "Diğer"} · ${Store.BES_SUBACCOUNTS[f.sub]}: ${Fmt.tl(Calc.fundValue(f))} (${Fmt.pctPlain(b.total ? Calc.fundValue(f) / b.total : 0)})`));
      }
    }
    const policies = d.assets.filter(Calc.isPolicy);
    if (policies.length) {
      lines.push("", `## Birikimli Hayat Sigortaları`);
      for (const a of policies) {
        const p = Calc.policy(a);
        lines.push(`- **${a.name}**${a.insurer ? ` (${a.insurer})` : ""}: ${p.paid}/${p.n} prim ödendi, ödenen ${fmtFx(p.paidFx, p.cur)} · portföy değeri ${Fmt.tl(p.valueTry)} (${BASIS_LABEL[p.basis]})${p.deductionPct != null ? ` · ${p.policyYear}. yıl çıkış kesintisi %${p.deductionPct}` : ""} · vadede ${fmtFx(p.maturityFx, p.cur)}${p.maturityDate ? ` (${Fmt.date(p.maturityDate)})` : ""}, yıllık ${Fmt.pct(p.irr, 2)} ${p.cur}`);
      }
    }
    const ranked = d.assets.filter((a) => Calc.cost(a) > 0 && !Calc.isPolicy(a) && !(Calc.isBes(a) && !(Number(a.contribution) > 0))).map((a) => ({ a, r: (Calc.value(a) - Calc.cost(a)) / Calc.cost(a) })).sort((x, y) => y.r - x.r);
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
      d.goals.forEach((g) => { const r = Calc.goal(g, s.total, st.inflation), m = (v) => Fmt.inCcy(v, r.cur); lines.push(`- ${g.name} (${r.cur}): ${Fmt.pctPlain(r.progress)} (${m(r.current)} / ${m(r.target)}), kalan süre ${Fmt.months(r.monthsToTarget)}${g.targetDate ? (r.onTrack ? ", yolunda" : `, gerekli aylık ${m(r.requiredMonthly)}`) : ""}`); });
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
    const t = AI.TASKS.report(PERIOD_LABEL[reportDays], Fmt.plain(reportMarkdown));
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

  /* ---------- Döviz kurları (TCMB) ---------- */
  function renderFx() {
    const fx = Rates.info, el = $("#fx-info");
    if (!el) return;
    el.innerHTML = fx
      ? `USD <b>${Fmt.tlOnly(fx.USD.alis, 4)}</b> · EUR <b>${Fmt.tlOnly(fx.EUR.alis, 4)}</b> — TCMB ${Fmt.date(fx.tarih)} tarihli gösterge kurları`
        + (Rates.error ? ` <span class="neg">(son güncelleme alınamadı: ${esc(Rates.error)})</span>` : "")
      : `<span class="neg">Kurlar henüz alınamadı${Rates.error ? `: ${esc(Rates.error)}` : ""}. İnternet bağlantısını kontrol edin.</span>`;
    // Otomatik fiyat kaynaklarının durumu
    const at = Prices.fetchedAt, err = Prices.errors;
    const row = (k, label) => {
      const when = at[k] ? new Date(at[k]).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" }) : null;
      return `${label}: ${err[k] ? `<span class="neg">alınamadı (${esc(err[k])})</span>${when ? ` · son: ${when}` : ""}` : when ? `güncel · ${when}` : "henüz yüklenmedi"}`;
    };
    $("#price-info").innerHTML = [row("funds", "Fon ve BES fiyatları (TEFAS)"), row("gold", "Altın/gümüş (Truncgil)"), row("stocks", "BIST hisseleri")].join("<br>");
  }
  $("#fx-refresh").addEventListener("click", async () => {
    await Promise.all([Rates.refresh(), Prices.refresh({ force: true })]); renderFx(); refresh();
    const errs = Object.keys(Prices.errors).length + (Rates.error ? 1 : 0);
    toast(errs ? "Bazı fiyatlar alınamadı — Ayarlar'a bakın" : "Kurlar ve fiyatlar güncel");
  });
  Rates.onChange(() => { renderFx(); refresh(); });
  Prices.onChange(() => { renderFx(); refresh(); });

  /* ---------- Ayarlar ---------- */
  function fillSettings() {
    const f = $("#settings-form"), st = D().settings;
    for (const k of ["inflation", "riskProfile", "monthlySaving", "age", "horizon", "model"]) if (f.elements[k]) f.elements[k].value = st[k] ?? "";
    f.elements.anonymize.checked = !!st.anonymize;
    renderFx();
    f.elements.apiKey.value = Store.getApiKey();
    f.elements.rememberKey.checked = Store.isKeyRemembered();
  }
  $("#settings-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target, st = D().settings;
    st.inflation = +f.elements.inflation.value || 0;
    st.riskProfile = f.elements.riskProfile.value;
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
  $("#file-merge").addEventListener("change", async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const text = await file.text();
      const r = Store.mergeAssets(text);
      if (r.duplicates.length && confirm(`Bu kayıtlar zaten var: ${r.duplicates.join(", ")}.\n\nDosyadaki bilgilerle GÜNCELLENSİN mi? (Tamam = güncelle, İptal = olduğu gibi bırak)`)) {
        r.updated = Store.mergeAssets(text, { overwrite: true }).updated;
        r.duplicates = [];
      }
      refresh();
      const lines = [];
      if (r.added.length) lines.push(`${r.added.length} varlık eklendi: ${r.added.join(", ")}`);
      if (r.updated.length) lines.push(`${r.updated.length} varlık güncellendi: ${r.updated.join(", ")}`);
      if (r.duplicates.length) lines.push(`Değiştirilmeden bırakıldı: ${r.duplicates.join(", ")}`);
      if (r.unsupported.length) lines.push(`Bu sürüm tanımıyor: ${r.unsupported.join(", ")}.\nSayfa eski sürümle açılmış olabilir — sayfayı yenileyip tekrar deneyin.`);
      if (!lines.length) lines.push("Dosyada eklenecek varlık bulunamadı.");
      if ((r.added.length || r.updated.length) && Drive.state.enabled) lines.push("Google Drive'a eşitleniyor; diğer cihazlarınızda da görünecek.");
      const fxMissing = D().assets.some((a) => Calc.isPolicy(a) && (a.currency || "USD") !== "TRY" && !Calc.fxRate(a.currency || "USD"));
      if (fxMissing) lines.push("⚠ TCMB kurları henüz alınamadı; döviz bazlı poliçeler şimdilik 0 görünür. İnternet bağlantısını kontrol edip sayfayı yenileyin.");
      alert(lines.join("\n\n"));
      if (r.added.length || r.updated.length) show("assets");
    } catch (err) { alert("Dosya okunamadı: " + err.message); }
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
    locked: ["warn", "Drive verisi şifreli — bu cihazda parola gerekli."],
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
    $("#drive-status-text").textContent = (st.code === "error" && st.message ? `${text}: ${st.message}` : st.code === "locked" && st.message ? st.message + "." : text) + (ds.enabled ? last : "");
    $("#drive-connect").hidden = ds.enabled && st.code !== "auth";
    $("#drive-connect").textContent = ds.enabled ? "Google ile oturum aç" : "Google Drive'a bağlan";
    $("#drive-sync").hidden = !ds.enabled;
    $("#drive-disconnect").hidden = !ds.enabled;
    // Her ekranda görünen küçük durum rozeti: yalnızca dikkat gerektiğinde
    const chip = $("#sync-chip");
    const attention = ds.enabled && ["auth", "error", "offline", "syncing", "pending", "locked"].includes(st.code);
    chip.hidden = !attention;
    if (attention) chip.innerHTML = `<span class="dot ${dot}"></span>${{ auth: "Drive: oturum aç", error: "Drive: hata", offline: "Çevrimdışı", syncing: "Eşitleniyor…", pending: "Kaydediliyor…", locked: "Drive: parola gir" }[st.code]}`;
    renderVault();
  }

  /* ---------- Drive şifrelemesi ---------- */
  function renderVault() {
    const ds = Drive.state, locked = Drive.status.code === "locked" || (Vault.enabled && !Vault.unlocked);
    const vis = { enable: false, unlock: false, change: false, lock: false, forgot: false, disable: false };
    let dot = "", text;
    if (!Vault.supported()) text = "Bu tarayıcıda kullanılamaz (https veya localhost gerekir).";
    else if (locked) {
      dot = "warn"; text = Drive.status.code === "locked" && Drive.status.message ? Drive.status.message + "." : "Açık — bu cihazda kilitli; eşitlemek için parolayı girin.";
      Object.assign(vis, { unlock: ds.enabled, forgot: ds.enabled });
    } else if (Vault.enabled) {
      dot = "ok"; text = "Açık — Drive'daki dosya şifreli, bu cihazda kilit açık.";
      Object.assign(vis, { change: true, lock: true, disable: true });
    } else {
      text = ds.enabled ? "Kapalı — Drive'daki dosya şifresiz." : "Kapalı — önce Google Drive'a bağlanın.";
      vis.enable = ds.enabled;
    }
    $("#vault-dot").className = "dot " + dot;
    $("#vault-status-text").textContent = text;
    for (const [k, v] of Object.entries(vis)) $("#vault-" + k).hidden = !v;
  }

  function passwordModal({ title, intro, confirmPw = true, button = "Tamam" }) {
    return new Promise((resolve) => {
      openModal(`
        <h2>${title}</h2>
        ${intro ? `<p class="hint full" style="margin:0">${intro}</p>` : ""}
        <label class="full">Parola<input type="password" name="pw" required minlength="${confirmPw ? 8 : 1}" autocomplete="${confirmPw ? "new-password" : "current-password"}"></label>
        ${confirmPw ? `<label class="full">Parola (tekrar)<input type="password" name="pw2" required autocomplete="new-password"></label>` : ""}
        <div class="actions">${cancelBtn}<button class="btn primary" value="save">${button}</button></div>`,
      (fd) => {
        if (confirmPw && fd.pw !== fd.pw2) { alert("Parolalar eşleşmiyor."); return false; }
        resolve(fd.pw);
      });
    });
  }

  async function vaultAction(busyMsg, fn) {
    toast(busyMsg);
    try { await fn(); } catch (e) { alert(e.message === "locked" ? "Drive verisi şifreli; önce parolayı girin." : e.message); }
    renderDrive();
  }
  /* Değişiklikten önce Drive'daki son hali çekilmiş ve kilidi açık olmalı. */
  async function freshSync() {
    await Drive.connect();
    if (Drive.status.code !== "ok") throw new Error("Önce Drive ile eşitleme tamamlanmalı: " + (Drive.status.message || Drive.status.code));
  }

  $("#vault-enable").addEventListener("click", async () => {
    const pw = await passwordModal({ title: "Drive Şifrelemesini Aç", button: "Şifrele",
      intro: "En az 8 karakter; uzun bir parola cümlesi önerilir. <b>Parolayı unutursanız Drive'daki dosya açılamaz</b> (bu cihazdaki kopyayla yeniden şifreleyebilirsiniz). Parolayı bir parola yöneticisinde saklayın. Diğer cihazlarınızda bir kez bu parola sorulacak." });
    vaultAction("Şifreleniyor…", async () => {
      await freshSync(); await Vault.setPassword(pw); await Drive.pushNow();
      if (Drive.status.code === "ok") toast("Drive'daki dosya artık şifreli");
    });
  });
  $("#vault-change").addEventListener("click", async () => {
    const pw = await passwordModal({ title: "Parolayı Değiştir", button: "Değiştir",
      intro: "Dosya yeni parolayla yeniden şifrelenir. Diğer cihazlarınızda yeni parola bir kez sorulacak." });
    vaultAction("Yeniden şifreleniyor…", async () => {
      await freshSync(); await Vault.setPassword(pw); await Drive.pushNow();
      if (Drive.status.code === "ok") toast("Parola değiştirildi");
    });
  });
  $("#vault-unlock").addEventListener("click", async () => {
    const pw = await passwordModal({ title: "Drive Parolası", confirmPw: false, button: "Kilidi aç",
      intro: "Drive'daki veri dosyası şifreli. Bu cihazda bir kez parolayı girin; sonraki açılışlarda sorulmaz." });
    vaultAction("Parola doğrulanıyor…", async () => {
      await Drive.unlock(pw);
      if (Drive.status.code === "ok") toast("Kilit açıldı, eşitlendi");
    });
  });
  $("#vault-lock").addEventListener("click", () => {
    if (!confirm("Bu cihazdaki şifre anahtarı silinsin mi? Eşitleme için parolayı yeniden girmeniz gerekir. (Bu cihazdaki yerel veri kopyası silinmez.)")) return;
    vaultAction("Kilitlendi", () => Vault.lock());
  });
  $("#vault-forgot").addEventListener("click", async () => {
    if (!confirm("Drive'daki şifreli dosyanın üzerine BU CİHAZDAKİ veriler yeni bir parolayla şifrelenerek yazılacak.\n\nDiğer cihazlarda yapılıp bu cihaza henüz gelmemiş değişiklikler kaybolur. Devam edilsin mi?")) return;
    const pw = await passwordModal({ title: "Yeni Parola Belirle", button: "Üzerine yaz",
      intro: "Diğer cihazlarınızda bu yeni parola sorulacak." });
    vaultAction("Şifreleniyor…", async () => {
      await Vault.setPassword(pw); await Drive.overwrite();
      toast("Drive'a yeni parolayla yazıldı");
    });
  });
  $("#vault-disable").addEventListener("click", () => {
    if (!confirm("Şifreleme kapatılsın mı? Drive'daki dosya şifresiz olarak yeniden yazılır; diğer cihazlarınız da onay sorduktan sonra şifresiz moda geçer.")) return;
    vaultAction("Şifre kaldırılıyor…", async () => {
      await freshSync(); await Vault.disable(); await Drive.pushNow();
      if (Drive.status.code === "ok") toast("Şifreleme kapatıldı");
    });
  });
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
  $("#sync-chip").addEventListener("click", () => Drive.status.code === "locked" ? $("#vault-unlock").click() : driveAction(() => Drive.connect()));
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
  Vault.load().then(renderVault);
  Rates.refresh().then(renderFx);
  Prices.refresh().then(renderFx);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { Rates.refresh(); Prices.refresh(); } });
  const fromHash = () => { const v = location.hash.slice(1); if ($("#view-" + v)) show(v); };
  window.addEventListener("hashchange", fromHash);
  fromHash();
})();
