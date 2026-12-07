// Sıfır bağımlılıklı tarayıcı-içi RTL Word (.docx) üreticisi
window.DocxBuilder = (() => {
  const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const enc = new TextEncoder();

  // CRC32 tablosu (ZIP biçimi için)
  const CRC_TABLE = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    CRC_TABLE[n] = c >>> 0;
  }

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function makeZip(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;

    for (const { name, data } of entries) {
      const nameBytes = enc.encode(name);
      const crc = crc32(data);
      const size = data.length;

      const lh = new ArrayBuffer(30 + nameBytes.length);
      const lv = new DataView(lh);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8
      lv.setUint16(8, 0, true);      // STORE
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      new Uint8Array(lh, 30).set(nameBytes);
      locals.push(new Uint8Array(lh), data);

      const ch = new ArrayBuffer(46 + nameBytes.length);
      const cv = new DataView(ch);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      new Uint8Array(ch, 46).set(nameBytes);
      centrals.push(new Uint8Array(ch));

      offset += 30 + nameBytes.length + size;
    }

    const centralSize = centrals.reduce((a, b) => a + b.length, 0);
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...locals, ...centrals, new Uint8Array(eocd)], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
  }

  function cleanXml(s) {
    return String(s || "").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\uFFFE\uFFFF]/g, "");
  }

  function escXml(s) {
    return cleanXml(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function runXml(txt, bold = false, sizeHp = 22, color = "111111", rtl = true) {
    const clean = cleanXml(txt);
    if (!clean) return "";
    let rpr = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>';
    if (bold) rpr += "<w:b/><w:bCs/>";
    rpr += `<w:sz w:val="${sizeHp}"/><w:szCs w:val="${sizeHp}"/><w:color w:val="${color}"/>`;
    if (rtl) rpr += "<w:rtl/>";
    return `<w:r><w:rPr>${rpr}</w:rPr><w:t xml:space="preserve">${escXml(clean)}</w:t></w:r>`;
  }

  function buildBlob(tid, d) {
    const title = cleanXml(d.title || tid);
    const part = d.partId || "IA";
    const pages = d.pages && d.pages.length ? `${d.pages[0]} – ${d.pages[d.pages.length - 1]}` : "Internet Archive";
    const op = d.originalPost || {};
    const replies = d.replies || [];
    const total = 1 + replies.length;

    const items = [
      `<w:p><w:pPr><w:bidi/><w:jc w:val="right"/><w:spacing w:after="100" w:line="276" w:lineRule="auto"/></w:pPr>${runXml(title, true, 28, "111111", true)}</w:p>`,
      `<w:p><w:pPr><w:jc w:val="left"/><w:spacing w:after="60"/><w:pBdr><w:bottom w:val="single" w:sz="8" w:space="6" w:color="888888"/></w:pBdr></w:pPr>${runXml(`Başlık Kodu: ${tid}  |  Şâmile Kısım: ${part}  |  Cilt/Sayfa: ${pages}  |  Toplam Mesaj: ${total}`, false, 19, "444444", false)}</w:p>`,
    ];
    if (d.sourceUrl) {
      items.push(`<w:p><w:pPr><w:jc w:val="left"/><w:spacing w:before="40" w:after="140"/></w:pPr>${runXml("Kaynak URL: " + d.sourceUrl, false, 17, "666666", false)}</w:p>`);
    }

    function addPost(label, p) {
      const author = cleanXml(p.author || "Bilinmiyor");
      const date = cleanXml(p.date || "");
      const pg = cleanXml(p.page || "");
      const body = cleanXml(p.text || p.content || "");
      const hdr = `[${label}]  ${author}` + (date ? `  |  ${date}` : "") + (pg ? `  |  Şâmile: ${pg}` : "");
      items.push(
        `<w:p><w:pPr><w:bidi/><w:jc w:val="right"/><w:spacing w:before="140" w:after="40"/><w:shd w:val="clear" w:color="auto" w:fill="EEF2F7"/><w:pBdr><w:right w:val="single" w:sz="12" w:space="6" w:color="1A365D"/></w:pBdr><w:keepNext/></w:pPr>${runXml(hdr, true, 20, "1A365D", true)}</w:p>`
      );
      for (const line of body.split(/\r?\n/)) {
        const s = line.trim();
        if (s) {
          items.push(`<w:p><w:pPr><w:bidi/><w:jc w:val="both"/><w:spacing w:before="20" w:after="60" w:line="276" w:lineRule="auto"/></w:pPr>${runXml(s, false, 23, "111111", true)}</w:p>`);
        }
      }
    }

    addPost("Açılış Mesajı (0)", op);
    replies.forEach((rep, i) => addPost(`Cevap #${i + 1}`, rep));

    const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417"/></w:sectPr>';
    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}"><w:body>${items.join("")}${sect}</w:body></w:document>`;
    const ctXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
    const relsXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';

    return makeZip([
      { name: "[Content_Types].xml", data: enc.encode(ctXml) },
      { name: "_rels/.rels", data: enc.encode(relsXml) },
      { name: "word/document.xml", data: enc.encode(docXml) },
    ]);
  }

  return { buildBlob };
})();
