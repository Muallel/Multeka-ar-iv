(() => {
  const BUCKET_BASE = "https://arabic-app.github.io/ahl-hadith-threads";
  const BM_STORAGE_KEY = "multeka_bookmarks_v1";

  const SHORTCUTS = {
    hadith: ["p2-c1", "p2-c2"],
    yazma: ["p4-c3", "p5-c7"],
    kitap: ["p4-c1", "p4-c3", "p5-c7"],
    tefsir: ["p3-c1"],
    akaid: ["p3-c2"],
    fikih: ["p3-c3", "p3-c4"],
  };

  const state = {
    sections: [],
    sectionMap: {},
    topics: [],           // { id, title, author, date, year, replies, bucket, section, nt, na }
    topicById: new Map(),
    members: [],          // { name, nn, topics, posts }
    bucketCache: new Map(),
    loadedSections: 0,
    totalSections: 0,
    ready: false,
    q: "",
    section: "all",
    author: "",
    year: "",
    sort: "replies",
    page: 1,
    activeThread: null,
    inThreadTerms: [],
    fontRem: 1.24,
    bookmarks: {},
  };

  const $ = (id) => document.getElementById(id);
  const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

  function esc(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function debounce(fn, ms) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add("hidden"), 2200);
  }

  // Fetch and auto-decompress .json.gz (handles both raw gzip and proxy-decompressed JSON)
  async function fetchJsonGz(url) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const buf = await resp.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
      if (typeof DecompressionStream === "undefined") {
        throw new Error("Tarayıcınız sıkıştırılmış arşiv çözümlemeyi (DecompressionStream) desteklemiyor. Güncel Chrome, Safari, Edge veya Firefox kullanın.");
      }
      const ds = new DecompressionStream("gzip");
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      const text = await new Response(stream).text();
      return JSON.parse(text);
    }
    return JSON.parse(new TextDecoder("utf-8").decode(bytes));
  }

  function highlightAr(text, rawTerms) {
    if (!text) return "";
    const terms = (rawTerms || []).map(TrAr.normalizeAr).filter((t) => t.length >= 2);
    if (!terms.length) return esc(text);

    const origChars = Array.from(text);
    const normChars = [];
    const origIdx = [];
    for (let i = 0; i < origChars.length; i++) {
      const ch = origChars[i];
      if (DIACRITICS.test(ch)) { DIACRITICS.lastIndex = 0; continue; }
      const n = TrAr.normalizeAr(ch);
      if (n) { normChars.push(n); origIdx.push(i); }
    }
    const normStr = normChars.join("");
    const marks = new Array(origChars.length).fill(false);

    for (const term of terms) {
      let pos = 0;
      while (true) {
        const idx = normStr.indexOf(term, pos);
        if (idx === -1) break;
        const s = origIdx[idx];
        const e = origIdx[idx + term.length - 1];
        for (let k = s; k <= e; k++) marks[k] = true;
        let k = e + 1;
        while (k < origChars.length && DIACRITICS.test(origChars[k])) {
          DIACRITICS.lastIndex = 0;
          marks[k] = true;
          k++;
        }
        pos = idx + term.length;
      }
    }

    let out = "";
    let open = false;
    for (let i = 0; i < origChars.length; i++) {
      if (marks[i] && !open) { out += "<mark>"; open = true; }
      else if (!marks[i] && open) { out += "</mark>"; open = false; }
      out += esc(origChars[i]);
    }
    if (open) out += "</mark>";
    return out;
  }

  // EMBED MODE (?embed=1 for Blogger iframe)
  function initEmbedMode() {
    const params = new URLSearchParams(window.location.search);
    if (params.get("embed") === "1") {
      document.body.classList.add("embedded");
      $("siteHeader").classList.add("hidden");
      $("embedBar").classList.remove("hidden");
      const cleanUrl = window.location.origin + window.location.pathname;
      $("fullScreenLink").href = cleanUrl;
    }
  }

  function notifyParentHeight() {
    if (document.body.classList.contains("embedded") && window.parent !== window) {
      const h = Math.max(document.documentElement.scrollHeight, 620);
      window.parent.postMessage({ type: "multeka-resize", height: h }, "*");
    }
  }

  // BOOKMARKS (localStorage)
  function loadBookmarksStore() {
    try {
      const raw = localStorage.getItem(BM_STORAGE_KEY);
      if (raw) state.bookmarks = JSON.parse(raw) || {};
    } catch {
      state.bookmarks = {};
    }
    updateBmCounts();
  }

  function saveBookmarksStore() {
    try {
      localStorage.setItem(BM_STORAGE_KEY, JSON.stringify(state.bookmarks));
    } catch {}
    updateBmCounts();
  }

  function updateBmCounts() {
    const cnt = Object.keys(state.bookmarks).length;
    document.querySelectorAll(".bm-count").forEach((el) => { el.textContent = String(cnt); });
  }

  function toggleBookmark(id, save, note = "") {
    if (save) {
      state.bookmarks[id] = { note, savedAt: new Date().toISOString() };
      toast("Favorilere eklendi");
    } else {
      delete state.bookmarks[id];
      toast("Favorilerden çıkarıldı");
    }
    saveBookmarksStore();
  }

  // VIEWS
  function switchView(name) {
    document.querySelectorAll(".nav-link").forEach((a) => a.classList.toggle("active", a.dataset.view === name));
    document.querySelectorAll(".main-view").forEach((m) => m.classList.toggle("hidden", m.id !== `view-${name}`));
    if (name === "bookmarks") renderBookmarksView();
    notifyParentHeight();
  }

  // LOAD DATA PROGRESSIVELY
  async function initData() {
    try {
      const [manifest, dict] = await Promise.all([
        fetch("data/manifest.json").then((r) => r.json()),
        fetch("data/tr_ar_dict.json").then((r) => r.json()),
      ]);
      TrAr.init(dict);
      state.sections = manifest.sections || [];
      state.totalSections = state.sections.length;
      for (const s of state.sections) state.sectionMap[s.id] = s;

      // Populate dropdowns
      const grp = $("sectionsOptGroup");
      grp.innerHTML = "";
      for (const s of state.sections) {
        const opt = document.createElement("option");
        opt.value = s.id;
        opt.textContent = `${s.name_tr} (${s.topics.toLocaleString("tr-TR")})`;
        grp.appendChild(opt);
      }
      const ySel = $("yearSelect");
      for (let y = 2001; y <= 2015; y++) {
        const opt = document.createElement("option");
        opt.value = String(y);
        opt.textContent = String(y);
        ySel.appendChild(opt);
      }

      // Prioritize Hadith sections first, then load remaining in parallel batches of 6
      const priority = ["p2-c1", "p2-c2", "p4-c3", "p5-c7"];
      const ordered = [
        ...state.sections.filter((s) => priority.includes(s.id)),
        ...state.sections.filter((s) => !priority.includes(s.id)),
      ];

      // Start members fetch in parallel
      fetchJsonGz("data/members.json.gz")
        .then((arr) => {
          state.members = arr.map(([name, topics, posts]) => ({
            name,
            nn: TrAr.normalizeAr(name),
            topics,
            posts,
          }));
        })
        .catch(() => {});

      const batchSize = 6;
      for (let i = 0; i < ordered.length; i += batchSize) {
        const batch = ordered.slice(i, i + batchSize);
        await Promise.all(
          batch.map(async (sec) => {
            const arr = await fetchJsonGz(`data/catalogs/${sec.id}.json.gz`);
            for (let k = 0; k < arr.length; k++) {
              const [id, title, author, date, replies, bucket] = arr[k];
              const year = date && date.length >= 4 ? parseInt(date.slice(0, 4), 10) || 0 : 0;
              const rec = {
                id,
                title,
                author,
                date,
                year,
                replies,
                bucket,
                section: sec.id,
                nt: TrAr.normalizeAr(title),
                na: TrAr.normalizeAr(author),
              };
              state.topics.push(rec);
              if (id) state.topicById.set(id, rec);
            }
            state.loadedSections++;
          })
        );
        if (i === 0) {
          // Show initial results right after first batch!
          runSearch();
        } else {
          updateLoadingStatus();
        }
      }

      // Final default sort by replies desc
      state.topics.sort((a, b) => (b.replies - a.replies) || (b.date > a.date ? 1 : -1));
      state.ready = true;
      runSearch();
    } catch (err) {
      $("statusLine").innerHTML = `<span style="color:#8a2520">Arşiv yüklenirken hata oluştu: ${esc(err.message)}</span>`;
    }
  }

  function updateLoadingStatus() {
    if (!state.ready) {
      $("statusLine").textContent = `Arşiv yükleniyor: ${state.loadedSections} / ${state.totalSections} bölüm (${state.topics.length.toLocaleString("tr-TR")} başlık)…`;
    }
  }

  function resolveSections(secArg) {
    if (!secArg || secArg === "all") return null;
    if (SHORTCUTS[secArg]) return new Set(SHORTCUTS[secArg]);
    return new Set([secArg]);
  }

  function updateClearBtn() {
    const hasFilter = Boolean(
      state.q.trim() || state.section !== "all" || state.author.trim() || state.year || state.sort !== "replies"
    );
    $("clearAllBtn").classList.toggle("hidden", !hasFilter);
  }

  // CLIENT-SIDE SEARCH
  function runSearch() {
    updateClearBtn();
    const t0 = performance.now();
    const parsedQ = TrAr.parseQuery(state.q);
    const posClauses = parsedQ.positive;
    const negClauses = parsedQ.negative;
    const authorClauses = state.author.trim() ? TrAr.parseQuery(state.author).positive : [];
    const allowedSecs = resolveSections(state.section);

    let yMin = 0, yMax = 0;
    if (state.year === "shamela") { yMin = 2001; yMax = 2010; }
    else if (state.year === "post2010") { yMin = 2011; yMax = 2025; }
    else if (/^\d{4}$/.test(state.year)) { yMin = yMax = Number(state.year); }

    const matched = [];
    const list = state.topics;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (allowedSecs && !allowedSecs.has(r.section)) continue;
      if (yMin && (r.year === 0 || r.year < yMin)) continue;
      if (yMax && (r.year === 0 || r.year > yMax)) continue;

      if (authorClauses.length) {
        let okA = true;
        for (let k = 0; k < authorClauses.length; k++) {
          if (!TrAr.clauseMatches(authorClauses[k], r.na)) { okA = false; break; }
        }
        if (!okA) continue;
      }

      if (negClauses.length) {
        let skip = false;
        for (let k = 0; k < negClauses.length; k++) {
          if (TrAr.clauseMatches(negClauses[k], r.nt)) { skip = true; break; }
        }
        if (skip) continue;
      }

      if (posClauses.length) {
        let ok = true;
        for (let k = 0; k < posClauses.length; k++) {
          if (!TrAr.clauseMatches(posClauses[k], r.nt)) { ok = false; break; }
        }
        if (!ok) continue;
      }

      matched.push(r);
    }

    if (state.sort === "date_asc") {
      matched.sort((a, b) => (a.date > b.date ? 1 : a.date < b.date ? -1 : b.replies - a.replies));
    } else if (state.sort === "date_desc") {
      matched.sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : b.replies - a.replies));
    } else if (!state.ready) {
      matched.sort((a, b) => b.replies - a.replies);
    }

    const limit = 35;
    const total = matched.length;
    const totalPages = total ? Math.ceil(total / limit) : 0;
    if (state.page > totalPages && totalPages > 0) state.page = 1;
    const start = (state.page - 1) * limit;
    const slice = matched.slice(start, start + limit);
    const ms = Math.round(performance.now() - t0);

    let trHtml = "";
    if (parsedQ.translations.length) {
      const parts = parsedQ.translations.map((t) => `${esc(t.tr)} → <span class="ar-eq">${esc(t.ar)}</span>`);
      trHtml = `<span class="tr-map">${parts.join(" &nbsp;+&nbsp; ")}</span>`;
    }
    const loadingSuffix = state.ready ? "" : ` · yükleniyor (${state.loadedSections}/${state.totalSections})`;
    $("statusLine").innerHTML = `
      <span><strong>${total.toLocaleString("tr-TR")}</strong> sonuç (${ms} ms${loadingSuffix})</span>
      ${trHtml}
    `;

    const el = $("resultsList");
    if (!slice.length) {
      el.innerHTML = `<div class="empty-msg">Sonuç bulunamadı. Farklı bir Türkçe kavram, daha kısa bir ifade veya doğrudan Arapça kelime deneyebilirsiniz.</div>`;
      $("pagination").classList.add("hidden");
      notifyParentHeight();
      return;
    }

    el.innerHTML = "";
    for (const item of slice) {
      el.appendChild(createResultRow(item, parsedQ.highlightTerms));
    }
    renderPagination(state.page, totalPages);
    notifyParentHeight();
  }

  const debouncedSearch = debounce(() => { state.page = 1; runSearch(); }, 180);

  function createResultRow(item, hlTerms = []) {
    const row = document.createElement("div");
    row.className = "result-row";
    const sec = state.sectionMap[item.section];
    const secTr = sec ? sec.name_tr : item.section;
    const bm = state.bookmarks[item.id];
    const isSaved = Boolean(bm);

    row.innerHTML = `
      <h3 class="result-title"><a href="#${esc(item.id)}">${highlightAr(item.title, hlTerms)}</a></h3>
      <div class="result-meta">
        <div class="meta-left">
          <span>${esc(secTr)}</span>
          <span>·</span>
          <span>${esc(item.date || "—")}</span>
          <span>·</span>
          <span>${item.replies} mesaj</span>
        </div>
        <div class="meta-right">
          <button type="button" class="author-btn" title="Bu yazarın başlıkları">${esc(item.author)}</button>
          <button type="button" class="star-link ${isSaved ? "saved" : ""}" title="Favori">${isSaved ? "★" : "☆"}</button>
        </div>
      </div>
      ${bm && bm.note ? `<div class="row-note">${esc(bm.note)}</div>` : ""}
    `;

    row.querySelector(".result-title a").addEventListener("click", (e) => {
      e.preventDefault();
      openReader(item.id);
    });

    row.querySelector(".author-btn").addEventListener("click", () => {
      state.author = item.author;
      $("authorInput").value = item.author;
      state.page = 1;
      switchView("search");
      runSearch();
    });

    const star = row.querySelector(".star-link");
    star.addEventListener("click", () => {
      const next = !star.classList.contains("saved");
      toggleBookmark(item.id, next, (bm && bm.note) || "");
      star.classList.toggle("saved", next);
      star.textContent = next ? "★" : "☆";
    });

    return row;
  }

  function renderPagination(cur, totalPages) {
    const pg = $("pagination");
    if (totalPages <= 1) { pg.classList.add("hidden"); return; }
    pg.classList.remove("hidden");
    pg.innerHTML = "";

    const prev = document.createElement("button");
    prev.textContent = "← Önceki";
    prev.disabled = cur <= 1;
    prev.addEventListener("click", () => { state.page = cur - 1; runSearch(); window.scrollTo(0, 0); });

    const label = document.createElement("span");
    label.textContent = `Sayfa ${cur} / ${totalPages}`;

    const next = document.createElement("button");
    next.textContent = "Sonraki →";
    next.disabled = cur >= totalPages;
    next.addEventListener("click", () => { state.page = cur + 1; runSearch(); window.scrollTo(0, 0); });

    pg.append(prev, label, next);
  }

  // AUTHOR AUTOCOMPLETE
  const suggestAuthors = debounce((q) => {
    const menu = $("authorMenu");
    if (!q.trim() || !state.members.length) { menu.classList.add("hidden"); return; }
    const clauses = TrAr.parseQuery(q).positive;
    if (!clauses.length) { menu.classList.add("hidden"); return; }

    const hits = [];
    for (let i = 0; i < state.members.length && hits.length < 8; i++) {
      const m = state.members[i];
      if (clauses.every((cl) => TrAr.clauseMatches(cl, m.nn))) hits.push(m);
    }
    if (!hits.length) { menu.classList.add("hidden"); return; }

    menu.innerHTML = "";
    for (const m of hits) {
      const opt = document.createElement("div");
      opt.className = "author-opt";
      opt.innerHTML = `<span class="cnt">${m.topics} konu</span><span class="ar" dir="rtl">${esc(m.name)}</span>`;
      opt.addEventListener("click", () => {
        $("authorInput").value = m.name;
        state.author = m.name;
        state.page = 1;
        menu.classList.add("hidden");
        runSearch();
      });
      menu.appendChild(opt);
    }
    menu.classList.remove("hidden");
  }, 150);

  // BOOKMARKS VIEW
  function renderBookmarksView() {
    const el = $("bookmarksList");
    const ids = Object.keys(state.bookmarks);
    if (!ids.length) {
      el.innerHTML = `<div class="empty-msg">Henüz kaydedilmiş başlık yok.</div>`;
      return;
    }
    ids.sort((a, b) => (state.bookmarks[b].savedAt || "").localeCompare(state.bookmarks[a].savedAt || ""));
    el.innerHTML = "";
    for (const id of ids) {
      const item = state.topicById.get(id);
      if (item) el.appendChild(createResultRow(item, []));
    }
  }

  // THREAD READER (direct fetch from arabic-app.github.io)
  async function openReader(tid) {
    const meta = state.topicById.get(tid);
    $("readerOverlay").classList.remove("hidden");
    $("readerOverlay").scrollTop = 0;
    document.body.style.overflow = "hidden";
    $("readerTitle").textContent = meta ? meta.title : "Yükleniyor…";
    $("readerMeta").textContent = "Tam metin getiriliyor…";
    $("readerPosts").innerHTML = "";
    $("inThreadInput").value = "";
    $("inThreadInfo").textContent = "";
    $("readerNoteRow").classList.add("hidden");
    state.inThreadTerms = [];

    if (!meta || !meta.bucket) {
      $("readerPosts").innerHTML = `<div class="err-box">Bu başlık için veri paketi bilgisi bulunamadı.</div>`;
      return;
    }

    try {
      let bucketObj = state.bucketCache.get(meta.bucket);
      if (!bucketObj) {
        bucketObj = await fetchJsonGz(`${BUCKET_BASE}/${meta.bucket}.json.gz`);
        state.bucketCache.set(meta.bucket, bucketObj);
      }

      let thread = null;
      if (Array.isArray(bucketObj)) {
        thread = bucketObj.find((x) => String(x.id || x.i) === tid);
      } else if (bucketObj && typeof bucketObj === "object") {
        thread = bucketObj[tid];
      }
      if (!thread) throw new Error("Başlık pakette bulunamadı.");

      const sec = state.sectionMap[meta.section];
      state.activeThread = {
        id: tid,
        title: thread.title || meta.title,
        partId: thread.partId || "",
        pages: thread.pages || [],
        sourceUrl: thread.sourceUrl || "",
        sectionTr: sec ? sec.name_tr : "",
        originalPost: thread.originalPost || {},
        replies: thread.replies || [],
      };

      const totalPosts = 1 + state.activeThread.replies.length;
      const pages = state.activeThread.pages.length
        ? `${state.activeThread.pages[0]}–${state.activeThread.pages[state.activeThread.pages.length - 1]}`
        : "Internet Archive";

      $("readerTitle").textContent = state.activeThread.title;
      $("readerMeta").textContent = `${state.activeThread.sectionTr} · Şâmile Kısım: ${state.activeThread.partId || "IA"} · Sayfa: ${pages} · ${totalPosts} mesaj · ID: ${tid}`;

      const bm = state.bookmarks[tid];
      syncReaderBm(Boolean(bm), (bm && bm.note) || "");
      renderPosts();
    } catch (err) {
      $("readerMeta").textContent = "";
      $("readerPosts").innerHTML = `<div class="err-box">Tam metin yüklenemedi: ${esc(err.message)}</div>`;
    }
  }

  function syncReaderBm(saved, note) {
    $("readerBm").textContent = saved ? "★ Favoride" : "☆ Favori";
    $("readerNoteRow").classList.toggle("hidden", !saved);
    $("readerNoteInput").value = note || "";
  }

  function renderPosts() {
    const t = state.activeThread;
    if (!t) return;
    const all = [
      { ...t.originalPost, _idx: 0 },
      ...t.replies.map((r, i) => ({ ...r, _idx: i + 1 })),
    ];

    const q = $("inThreadInput").value.trim();
    const parsed = q ? TrAr.parseQuery(q) : { positive: [], highlightTerms: [] };
    const clauses = parsed.positive;
    const hlTerms = parsed.highlightTerms.length ? parsed.highlightTerms : (q ? [q] : []);

    let shown = all;
    if (clauses.length) {
      shown = all.filter((p) => {
        const nt = TrAr.normalizeAr((p.text || p.content || "") + " " + (p.author || ""));
        return clauses.every((cl) => TrAr.clauseMatches(cl, nt));
      });
      $("inThreadInfo").textContent = `${shown.length} / ${all.length} mesaj`;
    } else {
      $("inThreadInfo").textContent = "";
    }

    const box = $("readerPosts");
    if (!shown.length) {
      box.innerHTML = `<div class="empty-msg">Bu başlık içinde eşleşen mesaj bulunamadı.</div>`;
      return;
    }

    box.innerHTML = "";
    for (const p of shown) {
      const div = document.createElement("article");
      div.className = "post-item";
      const lbl = p._idx === 0 ? "Açılış" : `#${p._idx}`;
      const pg = p.page ? ` · s. ${p.page}` : "";
      div.innerHTML = `
        <div class="post-header">
          <span>${lbl} · ${esc(p.date || "")}${esc(pg)}</span>
          <span class="post-author" dir="rtl">${esc(p.author || "Bilinmiyor")}</span>
        </div>
        <div class="post-body">${highlightAr((p.text || p.content || "").trim(), hlTerms)}</div>
      `;
      box.appendChild(div);
    }
  }

  function closeReader() {
    $("readerOverlay").classList.add("hidden");
    document.body.style.overflow = "";
    state.activeThread = null;
  }

  // EVENTS
  function bind() {
    $("homeLink").addEventListener("click", (e) => {
      e.preventDefault();
      state.q = ""; state.section = "all"; state.author = ""; state.year = ""; state.sort = "replies"; state.page = 1;
      $("qInput").value = ""; $("sectionSelect").value = "all"; $("authorInput").value = ""; $("yearSelect").value = ""; $("sortSelect").value = "replies";
      switchView("search");
      runSearch();
    });

    document.querySelectorAll(".nav-link").forEach((a) => {
      a.addEventListener("click", (e) => {
        e.preventDefault();
        switchView(a.dataset.view);
      });
    });

    $("searchForm").addEventListener("submit", (e) => {
      e.preventDefault();
      state.q = $("qInput").value;
      state.page = 1;
      runSearch();
    });

    $("qInput").addEventListener("input", (e) => {
      state.q = e.target.value;
      debouncedSearch();
    });

    $("sectionSelect").addEventListener("change", (e) => {
      state.section = e.target.value;
      state.page = 1;
      runSearch();
    });

    $("authorInput").addEventListener("input", (e) => {
      state.author = e.target.value;
      suggestAuthors(e.target.value);
      debouncedSearch();
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".author-wrap")) $("authorMenu").classList.add("hidden");
    });

    $("yearSelect").addEventListener("change", (e) => {
      state.year = e.target.value;
      state.page = 1;
      runSearch();
    });

    $("sortSelect").addEventListener("change", (e) => {
      state.sort = e.target.value;
      state.page = 1;
      runSearch();
    });

    $("clearAllBtn").addEventListener("click", () => {
      state.q = ""; state.section = "all"; state.author = ""; state.year = ""; state.sort = "replies"; state.page = 1;
      $("qInput").value = ""; $("sectionSelect").value = "all"; $("authorInput").value = ""; $("yearSelect").value = ""; $("sortSelect").value = "replies";
      runSearch();
    });

    $("readerClose").addEventListener("click", closeReader);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("readerOverlay").classList.contains("hidden")) closeReader();
    });

    $("fontInc").addEventListener("click", () => {
      state.fontRem = Math.min(2.0, +(state.fontRem + 0.12).toFixed(2));
      document.documentElement.style.setProperty("--ar-size", state.fontRem + "rem");
    });
    $("fontDec").addEventListener("click", () => {
      state.fontRem = Math.max(0.95, +(state.fontRem - 0.12).toFixed(2));
      document.documentElement.style.setProperty("--ar-size", state.fontRem + "rem");
    });

    $("copyCite").addEventListener("click", () => {
      const t = state.activeThread;
      if (!t) return;
      const pages = t.pages && t.pages.length ? `${t.pages[0]}–${t.pages[t.pages.length - 1]}` : "Internet Archive";
      const author = (t.originalPost && t.originalPost.author) || "";
      const date = (t.originalPost && t.originalPost.date) || "";
      const cite = `${author}, "${t.title}", Erşîfü Mültekâ Ehli’l-Hadîs (el-Mektebetü’ş-Şâmile, Kısım: ${t.partId || "IA"}, s. ${pages}; Başlık ID: ${t.id}${date ? "; Tarih: " + date : ""}).`;
      navigator.clipboard.writeText(cite).then(() => toast("Künye kopyalandı"));
    });

    $("readerDocx").addEventListener("click", () => {
      const t = state.activeThread;
      if (!t) return;
      const blob = DocxBuilder.buildBlob(t.id, t);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `multeka_${t.id.replace(/[^A-Za-z0-9._-]+/g, "_")}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast("Word (.docx) indirildi");
    });

    $("readerBm").addEventListener("click", () => {
      const t = state.activeThread;
      if (!t) return;
      const next = !Boolean(state.bookmarks[t.id]);
      toggleBookmark(t.id, next, $("readerNoteInput").value.trim());
      syncReaderBm(next, $("readerNoteInput").value.trim());
      runSearch();
    });

    $("saveNoteBtn").addEventListener("click", () => {
      const t = state.activeThread;
      if (!t) return;
      const note = $("readerNoteInput").value.trim();
      toggleBookmark(t.id, true, note);
      toast("Not kaydedildi");
      runSearch();
    });

    $("inThreadInput").addEventListener("input", debounce(renderPosts, 160));
  }

  initEmbedMode();
  loadBookmarksStore();
  bind();
  initData();
})();
