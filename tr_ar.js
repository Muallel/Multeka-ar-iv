// Türkçe -> Arapça Hadis, Ricâl, İlel ve İslâmî İlimler arama dönüştürücüsü (Tarayıcı sürümü)
window.TrAr = (() => {
  const DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
  const ALIF_RE = /[أإآٱ]/g;
  const ARABIC_RE = /[\u0600-\u06FF]/;
  const LATIN_RE = /[A-Za-zÇĞİÖŞÜçğıöşü]/;

  const PHONETIC_MAP = {
    b: "ب", p: "ب", t: "[تط]", c: "ج", "ç": "ج", h: "[حهخ]",
    d: "[دضذظ]", r: "ر", z: "[زذظ]", s: "[سصث]", "ş": "ش",
    g: "[غجق]", "ğ": "[غع]", f: "ف", k: "[كق]", q: "ق",
    l: "ل", m: "م", n: "ن", v: "و", w: "و", y: "ي",
  };

  let PHRASE_MAP = {};
  let WORD_MAP = {};
  let TR_SUFFIXES = [];
  let TR_STOPWORDS = new Set();

  function init(dict) {
    PHRASE_MAP = dict.phrases || {};
    WORD_MAP = dict.words || {};
    TR_SUFFIXES = dict.suffixes || [];
    TR_STOPWORDS = new Set(dict.stopwords || []);
  }

  function normalizeAr(text) {
    if (!text) return "";
    return text
      .replace(DIACRITICS_RE, "")
      .replace(ALIF_RE, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function normalizeTr(text) {
    if (!text) return "";
    return text
      .replace(/İ/g, "i")
      .replace(/I/g, "ı")
      .toLowerCase()
      .replace(/â/g, "a")
      .replace(/î/g, "i")
      .replace(/û/g, "u")
      .replace(/['’‘]/g, "")
      .replace(/-/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function foldAscii(text) {
    return normalizeTr(text)
      .replace(/ı/g, "i")
      .replace(/ş/g, "s")
      .replace(/ğ/g, "g")
      .replace(/ü/g, "u")
      .replace(/ö/g, "o")
      .replace(/ç/g, "c");
  }

  function lookupWord(rawWord) {
    const f = foldAscii(rawWord);
    if (!f) return null;
    if (WORD_MAP[f]) return WORD_MAP[f];
    const nt = normalizeTr(rawWord);
    for (const suf of TR_SUFFIXES) {
      if (nt.endsWith(suf) && nt.length - suf.length >= 3) {
        const stem = foldAscii(nt.slice(0, -suf.length));
        if (WORD_MAP[stem]) return WORD_MAP[stem];
        if (stem.endsWith("b") && WORD_MAP[stem.slice(0, -1) + "p"]) return WORD_MAP[stem.slice(0, -1) + "p"];
        if (stem.endsWith("d") && WORD_MAP[stem.slice(0, -1) + "t"]) return WORD_MAP[stem.slice(0, -1) + "t"];
        if (stem.endsWith("c") && WORD_MAP[stem.slice(0, -1) + "ç"]) return WORD_MAP[stem.slice(0, -1) + "ç"];
      }
    }
    return null;
  }

  function buildPhoneticRegex(rawWord) {
    let w = normalizeTr(rawWord);
    if (w.length >= 6) {
      for (const suf of ["nin", "nın", "nun", "nün", "den", "dan", "ler", "lar"]) {
        if (w.endsWith(suf) && w.length - suf.length >= 4) {
          w = w.slice(0, -suf.length);
          break;
        }
      }
    }
    w = w.replace(/([bcçdfgğhklmnprsştvyz])\1+/g, "$1");
    if (w.length < 3) return null;

    let pattern = "";
    const n = w.length;
    for (let i = 0; i < n; i++) {
      const ch = w[i];
      if (PHONETIC_MAP[ch]) {
        pattern += PHONETIC_MAP[ch];
      } else if (ch === "a" || ch === "e") {
        pattern += i === n - 1 ? "[اه]?" : "[اع]?";
      } else if (ch === "i" || ch === "ı") {
        pattern += i === 0 ? "[اع]?" : i === n - 1 ? "ي" : "ي?";
      } else if ("uoöü".includes(ch)) {
        pattern += i === 0 ? "[اع]?و?" : "و?";
      }
    }
    if (!pattern) return null;
    try {
      return new RegExp("(?:^|\\s)(?:ال)?" + pattern);
    } catch {
      return null;
    }
  }

  function parseQuery(rawQuery) {
    const q = (rawQuery || "").trim();
    if (!q) return { positive: [], negative: [], translations: [], highlightTerms: [] };

    const hasAr = ARABIC_RE.test(q);
    const hasLat = LATIN_RE.test(q);
    const positive = [];
    const negative = [];
    const translations = [];
    const highlightTerms = [];

    if (hasAr && !hasLat) {
      const re = /(-?)"([^"]+)"|(-?)([^,\s]+)/g;
      let m;
      while ((m = re.exec(q)) !== null) {
        const neg = Boolean(m[1] || m[3]);
        const val = (m[2] !== undefined ? m[2] : m[4]).trim();
        const nv = normalizeAr(val);
        if (!nv) continue;
        const cl = { kind: "any_sub", alts: [nv], disp: val };
        if (neg) negative.push(cl);
        else { positive.push(cl); highlightTerms.push(val); }
      }
      return { positive, negative, translations, highlightTerms };
    }

    let working = q.replace(/-"([^"]+)"|-([^\s,]+)/g, (_, g1, g2) => {
      const val = (g1 || g2 || "").trim();
      if (!val) return " ";
      if (ARABIC_RE.test(val)) {
        const nv = normalizeAr(val);
        if (nv) negative.push({ kind: "any_sub", alts: [nv], disp: val });
      } else {
        const f = foldAscii(val);
        const alts = PHRASE_MAP[f] || lookupWord(val);
        if (alts) {
          negative.push({ kind: "any_sub", alts: alts.map(normalizeAr).filter(Boolean), disp: alts[0] });
        } else {
          const rx = buildPhoneticRegex(val);
          if (rx) negative.push({ kind: "regex", re: rx, disp: val });
        }
      }
      return " ";
    });

    working = working.replace(/[\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+)*/g, (m) => {
      const val = m.trim();
      const nv = normalizeAr(val);
      if (nv) {
        positive.push({ kind: "any_sub", alts: [nv], disp: val });
        highlightTerms.push(val);
      }
      return " ";
    });

    working = working.replace(/[",]/g, " ");
    const words = normalizeTr(working).split(" ").filter(Boolean);

    let i = 0;
    const n = words.length;
    while (i < n) {
      let matched = false;
      for (const span of [3, 2]) {
        if (i + span <= n) {
          const candRaw = words.slice(i, i + span).join(" ");
          const candFold = foldAscii(candRaw);
          let alts = PHRASE_MAP[candFold];
          if (!alts) {
            const last = words[i + span - 1];
            for (const suf of TR_SUFFIXES) {
              if (last.endsWith(suf) && last.length - suf.length >= 3) {
                const altCand = foldAscii(words.slice(i, i + span - 1).concat([last.slice(0, -suf.length)]).join(" "));
                if (PHRASE_MAP[altCand]) { alts = PHRASE_MAP[altCand]; break; }
              }
            }
          }
          if (alts) {
            const normAlts = [...new Set(alts.map(normalizeAr).filter(Boolean))];
            positive.push({ kind: "any_sub", alts: normAlts, disp: alts[0] });
            translations.push({ tr: candRaw, ar: alts.slice(0, 2).join(" / ") });
            highlightTerms.push(...alts);
            i += span;
            matched = true;
            break;
          }
        }
      }
      if (matched) continue;

      const w = words[i++];
      const wf = foldAscii(w);
      if (TR_STOPWORDS.has(wf) && n > 1) continue;

      const alts = lookupWord(w);
      if (alts) {
        const normAlts = [...new Set(alts.map(normalizeAr).filter(Boolean))];
        positive.push({ kind: "any_sub", alts: normAlts, disp: alts[0] });
        translations.push({ tr: w, ar: alts.slice(0, 2).join(" / ") });
        highlightTerms.push(...alts);
      } else {
        const rx = buildPhoneticRegex(w);
        if (rx) {
          positive.push({ kind: "regex_or_raw", re: rx, raw: wf, disp: w });
          translations.push({ tr: w, ar: `~${w}` });
        } else {
          positive.push({ kind: "any_sub", alts: [wf], disp: w });
        }
      }
    }

    return { positive, negative, translations, highlightTerms: [...new Set(highlightTerms)] };
  }

  function clauseMatches(cl, normText) {
    if (cl.kind === "any_sub") {
      for (let i = 0; i < cl.alts.length; i++) {
        if (normText.includes(cl.alts[i])) return true;
      }
      return false;
    }
    if (cl.kind === "regex") return cl.re.test(normText);
    if (cl.kind === "regex_or_raw") return normText.includes(cl.raw) || cl.re.test(normText);
    return false;
  }

  return { init, normalizeAr, parseQuery, clauseMatches };
})();
