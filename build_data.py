#!/usr/bin/env python3
"""
Yerel multeka-arsiv veritabanını GitHub Pages / Cloudflare Pages için
ultra-kompakt statik JSON.GZ paketlerine dönüştürür.
"""

import datetime
import gzip
import json
import os
import re
import sys

UI_DIR = "/Users/mucahitgulyavsan/.gemini/antigravity/scratch/multeka-arsiv-ui"
if UI_DIR not in sys.path:
    sys.path.insert(0, UI_DIR)

import tr_ar  # noqa: E402

SRC_DATA = os.path.expanduser("~/.gemini/config/skills/multeka-arsiv/data")
SRC_CAT = os.path.join(SRC_DATA, "catalogs")
OUT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DATA = os.path.join(OUT_DIR, "data")
OUT_CAT = os.path.join(OUT_DATA, "catalogs")

DATE_RE = re.compile(r"(\d{2})\s*-\s*(\d{2})\s*-\s*(\d{2,4})")

SECTION_TR = {
    "p1-c1": "Genel Şer‘î Forum",
    "p2-c1": "Hadis Araştırmaları",
    "p2-c2": "Tahriç ve İsnad İncelemeleri",
    "p3-c1": "Kur’an ve Tefsir İlimleri",
    "p3-c2": "Akaid",
    "p3-c3": "Fıkıh Araştırmaları",
    "p3-c4": "Usûl-i Fıkıh",
    "p3-c5": "Arap Dili ve İlimleri",
    "p3-c6": "Siyer, Tarih ve Ensâb",
    "p3-c7": "Çağdaş Ulemâ Terâcimi",
    "p4-c1": "Kitap ve Araştırma Hazinesi",
    "p4-c2": "el-Mektebetü’ş-Şâmile",
    "p4-c3": "Yazma Eserler",
    "p4-c4": "İslâmî Yazılımlar",
    "p5-c1": "İlim Talebi ve Yöntem",
    "p5-c2": "Sesli Dersler",
    "p5-c3": "Ders ve Konferans Duyuruları",
    "p5-c4": "İslâmî Medya",
    "p5-c5": "Rivayet ve İcâzet",
    "p5-c6": "Hanım İlim Talebeleri",
    "p5-c7": "Kitap ve Matbuat Meseleleri",
    "p5-c8": "Yüksek Lisans ve Doktora Tezleri",
    "p5-c9": "Serbest Konular",
}


def fmt_date(val, ts=None) -> str:
    if isinstance(ts, (int, float)) and ts > 0:
        sec = ts / 1000.0 if ts > 1e11 else ts
        try:
            return datetime.datetime.fromtimestamp(sec, datetime.timezone.utc).strftime("%Y-%m-%d")
        except Exception:
            pass
    if not val:
        return ""
    s = str(val)
    m = DATE_RE.search(s)
    if m:
        dd, mm, yy = m.group(1), m.group(2), m.group(3)
        yyyy = ("20" + yy) if len(yy) == 2 else yy
        return f"{yyyy}-{mm}-{dd}"
    return s[:10]


def main():
    os.makedirs(OUT_CAT, exist_ok=True)
    with open(os.path.join(SRC_DATA, "sections.json"), "r", encoding="utf-8") as f:
        raw_secs = json.load(f)

    sections_out = []
    total_topics = 0
    total_bytes = 0

    for s in raw_secs:
        sid = s["id"]
        in_path = os.path.join(SRC_CAT, f"{sid}.json.gz")
        if not os.path.exists(in_path):
            continue
        with gzip.open(in_path, "rt", encoding="utf-8") as f:
            obj = json.load(f)
        raw_topics = obj if isinstance(obj, list) else obj.get("topics", obj.get("threads", []))

        # Compact tuple format: [id, title, author, date, replies, bucket]
        compact = []
        for t in raw_topics:
            compact.append([
                str(t.get("i") or t.get("id") or ""),
                t.get("t") or t.get("title") or "",
                t.get("a") or t.get("author") or "",
                fmt_date(t.get("d") or t.get("date"), t.get("timestamp")),
                int(t.get("postCount") or t.get("r") or t.get("replies") or 0),
                t.get("b") or t.get("bucket") or "",
            ])

        out_path = os.path.join(OUT_CAT, f"{sid}.json.gz")
        raw_bytes = json.dumps(compact, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        with gzip.open(out_path, "wb", compresslevel=9) as f:
            f.write(raw_bytes)

        sz = os.path.getsize(out_path)
        total_bytes += sz
        total_topics += len(compact)
        sections_out.append({
            "id": sid,
            "name_ar": s.get("name_ar", ""),
            "name_tr": SECTION_TR.get(sid, sid),
            "topics": len(compact),
            "size_kb": round(sz / 1024, 1),
        })

    # Compact members: [name, topics, posts] sorted by topics desc
    with gzip.open(os.path.join(SRC_DATA, "members_index.json.gz"), "rt", encoding="utf-8") as f:
        mobj = json.load(f)
    raw_m = mobj if isinstance(mobj, list) else mobj.get("members", [])
    compact_m = []
    for m in raw_m:
        if isinstance(m, list):
            name = m[1] if len(m) > 1 else ""
            tc = int(m[2]) if len(m) > 2 else 0
            pc = int(m[3]) if len(m) > 3 else 0
        else:
            name = m.get("n") or m.get("name") or ""
            tc = int(m.get("t", m.get("topics", 0)))
            pc = int(m.get("p", m.get("posts", 0)))
        if name:
            compact_m.append([name, tc, pc])
    compact_m.sort(key=lambda x: (x[1], x[2]), reverse=True)
    m_out = os.path.join(OUT_DATA, "members.json.gz")
    with gzip.open(m_out, "wb", compresslevel=9) as f:
        f.write(json.dumps(compact_m, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    m_sz = os.path.getsize(m_out)

    # Write manifest
    manifest = {
        "total_topics": total_topics,
        "total_members": len(compact_m),
        "sections": sections_out,
    }
    with open(os.path.join(OUT_DATA, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, separators=(",", ":"))

    # Export Turkish->Arabic dictionary directly from tr_ar.py so JS stays 100% synced!
    dict_payload = {
        "phrases": tr_ar.PHRASE_MAP,
        "words": tr_ar.WORD_MAP,
        "suffixes": tr_ar.TR_SUFFIXES,
        "stopwords": sorted(tr_ar.TR_STOPWORDS),
    }
    with open(os.path.join(OUT_DATA, "tr_ar_dict.json"), "w", encoding="utf-8") as f:
        json.dump(dict_payload, f, ensure_ascii=False, separators=(",", ":"))

    print(
        f"[OK] Statik veri paketi oluşturuldu: {total_topics:,} konu ({total_bytes/1024/1024:.2f} MB), "
        f"{len(compact_m):,} üye ({m_sz/1024:.1f} KB), {len(sections_out)} bölüm."
    )


if __name__ == "__main__":
    main()
