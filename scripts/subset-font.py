#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""重新產生手寫字型子集 fonts/iansui-subset.woff2 與字集清單 fonts/chars.txt。

用法（在專案根目錄）：
    python3 -m pip install --user fonttools brotli      # 只需一次
    python3 scripts/subset-font.py                      # 自動找原始字型，找不到就下載
    python3 scripts/subset-font.py --font ~/Downloads/Iansui-Regular.ttf
    python3 scripts/subset-font.py --no-research        # 正式資料齊全後：不再用 research/ 補字
    python3 scripts/subset-font.py --check              # 只檢查資料用字是否都在現有子集裡，不重產

字集來源（依 .claude/skills/livecam-design 第 4.1 節），分三層：
  1. 必收：ASCII、固定標點，以及 index.html、app.js 裡出現的所有中日文字
     （這兩個檔都還不存在時，改用 demos/demo-a2-pencil.html 的介面字）。
  2. 必收：data/cameras.json、data/spots.json（以及 data/parts/*.json）每筆的中文名稱、短名稱、
     景點名、地區名、區域名。日文原名不用手寫字，不收。
  3. 補字（可用 --no-research 關掉）：先補整組平假名／片假名（中文名稱裡偶爾夾假名），
     再補 research/cameras-*.md 出現的漢字（依出現次數由多到少），在大小上限內能放多少放多少。
     正式資料還沒整理完時，用它先把可能出現的地名字備好。

大小上限預設 260 KB。第 1、2 層超過上限時，照 skill 的做法把第 2 層縮成只收短名稱與景點名；
還是超過就照樣產出並以結束碼 1 提醒。檔案不存在一律略過、不報錯；可重複執行，輸出固定。
"""
import argparse
import glob
import hashlib
import io
import json
import os
import re
import sys
import urllib.request
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT_URL = "https://raw.githubusercontent.com/ButTaiwan/iansui/main/fonts/ttf/Iansui-Regular.ttf"
OUT_FONT = os.path.join(ROOT, "fonts", "iansui-subset.woff2")
OUT_CHARS = os.path.join(ROOT, "fonts", "chars.txt")
CACHE_FONT = os.path.join(ROOT, "fonts", "src", "Iansui-Regular.ttf")   # 已列入 .gitignore

ASCII = "".join(chr(c) for c in range(0x20, 0x7F))
PUNCT = "，。、！？：；（）「」『』・→↗＋－…／％°±～〜—★☆々〆ー"
KANA = "".join(chr(c) for c in range(0x3041, 0x3097)) + "".join(chr(c) for c in range(0x30A1, 0x30FB))
LAYOUT_FEATURES = ["kern", "palt", "locl", "liga"]


def is_han(ch):
    o = ord(ch)
    return 0x3400 <= o <= 0x4DBF or 0x4E00 <= o <= 0x9FFF or 0xF900 <= o <= 0xFAFF or 0x20000 <= o <= 0x2FA1F


def is_cjk_text(ch):
    """漢字、假名、CJK 標點、全形符號。"""
    o = ord(ch)
    return is_han(ch) or 0x3000 <= o <= 0x30FF or 0xFF00 <= o <= 0xFFEF


def read_text(path):
    try:
        with io.open(path, encoding="utf-8") as f:
            return f.read()
    except (OSError, UnicodeDecodeError):
        return ""


def load_json(path):
    try:
        with io.open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def records(doc, key):
    """接受 [..] 或 {key:[..]} 兩種包法。"""
    if isinstance(doc, list):
        return [r for r in doc if isinstance(r, dict)]
    if isinstance(doc, dict) and isinstance(doc.get(key), list):
        return [r for r in doc[key] if isinstance(r, dict)]
    return []


def zh_name(rec):
    name = rec.get("name")
    if isinstance(name, dict) and isinstance(name.get("zh"), str):
        return name["zh"]
    if isinstance(rec.get("name_zh"), str):
        return rec["name_zh"]
    return name if isinstance(name, str) else ""


def data_strings():
    """回傳 (完整字串清單, 精簡字串清單)。精簡＝只有短名稱與景點名。"""
    full, slim = [], []
    cam_files = [os.path.join(ROOT, "data", "cameras.json")]
    spot_files = [os.path.join(ROOT, "data", "spots.json")]
    for p in sorted(glob.glob(os.path.join(ROOT, "data", "parts", "*.json"))):
        (spot_files if p.endswith("-spots.json") else cam_files).append(p)
    for p in cam_files:
        for r in records(load_json(p), "cameras"):
            short = r.get("nameShort") if isinstance(r.get("nameShort"), str) else ""
            spot = r.get("spot") if isinstance(r.get("spot"), str) else ""
            slim += [short or zh_name(r), spot]
            full += [zh_name(r), short, spot]
            full += [r.get(k) for k in ("area", "region") if isinstance(r.get(k), str)]
    for p in spot_files:
        for r in records(load_json(p), "spots"):
            slim.append(zh_name(r))
            full.append(zh_name(r))
            full += [r.get(k) for k in ("area", "region") if isinstance(r.get(k), str)]
    return [s for s in full if s], [s for s in slim if s]


def ui_chars():
    paths = [os.path.join(ROOT, "index.html"), os.path.join(ROOT, "app.js")]
    used = [p for p in paths if os.path.exists(p)]
    if not used:
        used = [os.path.join(ROOT, "demos", "demo-a2-pencil.html")]
    text = "".join(read_text(p) for p in used)
    return {c for c in text if is_cjk_text(c)}, [os.path.relpath(p, ROOT) for p in used if os.path.exists(p)]


def research_ranked():
    cnt = Counter()
    files = sorted(glob.glob(os.path.join(ROOT, "research", "cameras-*.md")))
    for p in files:
        cnt.update(c for c in read_text(p) if is_han(c))
    ranked = [c for c, _ in sorted(cnt.items(), key=lambda kv: (-kv[1], kv[0]))]
    return ranked, len(files)


def find_font(arg):
    cands = [arg, os.environ.get("IANSUI_TTF"), CACHE_FONT]
    for c in cands:
        if c and os.path.isfile(os.path.expanduser(c)):
            return os.path.expanduser(c)
    if arg:
        sys.exit("找不到字型檔：%s" % arg)
    print("找不到原始字型，從 %s 下載（約 9.4 MB）…" % FONT_URL)
    os.makedirs(os.path.dirname(CACHE_FONT), exist_ok=True)
    req = urllib.request.Request(FONT_URL, headers={"User-Agent": "font-subset-script/1.0"})
    with urllib.request.urlopen(req, timeout=120) as res, open(CACHE_FONT, "wb") as out:
        out.write(res.read())
    return CACHE_FONT


def make_subset(font_path, text):
    from fontTools import subset
    from fontTools.ttLib import TTFont
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.hinting = False
    opts.layout_features = LAYOUT_FEATURES
    opts.name_IDs = [0, 1, 2, 3, 4, 6, 13, 14]      # 保留著作權與授權聲明
    opts.notdef_outline = True
    opts.recalc_timestamp = False                    # 輸出固定，git 差異乾淨
    font = TTFont(font_path, recalcTimestamp=False)
    sub = subset.Subsetter(opts)
    sub.populate(text=text)
    sub.subset(font)
    font.flavor = "woff2"
    buf = io.BytesIO()
    font.save(buf)
    return buf.getvalue()


def font_cmap(path_or_bytes):
    from fontTools.ttLib import TTFont
    src = io.BytesIO(path_or_bytes) if isinstance(path_or_bytes, bytes) else path_or_bytes
    return set(TTFont(src, lazy=True).getBestCmap().keys())


def ordered(chars):
    return "".join(sorted(set(chars), key=ord))


def main():
    ap = argparse.ArgumentParser(description="重新產生芫荽手寫字型子集")
    ap.add_argument("--font", help="Iansui-Regular.ttf 的路徑（也可用環境變數 IANSUI_TTF）")
    ap.add_argument("--max-kb", type=float, default=260.0, help="大小上限（KB），預設 260")
    ap.add_argument("--no-research", action="store_true", help="不用 research/ 的漢字補字")
    ap.add_argument("--check", action="store_true", help="只檢查資料用字是否都在現有子集裡")
    args = ap.parse_args()

    try:
        import fontTools  # noqa: F401
        import brotli  # noqa: F401
    except ImportError:
        sys.exit("缺少套件，請先執行：python3 -m pip install --user fonttools brotli")

    ui, ui_files = ui_chars()
    full, slim = data_strings()
    data_full = {c for s in full for c in s if is_cjk_text(c)}
    data_slim = {c for s in slim for c in s if is_cjk_text(c)}
    base = set(ASCII) | set(PUNCT) | ui
    print("介面字來源：%s（%d 個中日文字元）" % ("、".join(ui_files) or "無", len(ui)))
    print("資料名稱用字：%d 個（精簡後 %d 個）" % (len(data_full), len(data_slim)))

    if args.check:
        if not os.path.exists(OUT_FONT):
            sys.exit("還沒有 %s，請先不加 --check 執行一次" % os.path.relpath(OUT_FONT, ROOT))
        have = font_cmap(OUT_FONT)
        missing = ordered(c for c in (ui | data_full) if ord(c) not in have)
        if missing:
            print("子集缺 %d 個字，請重跑本腳本：%s" % (len(missing), missing))
            return 1
        print("介面與資料用字都在現有子集裡。")
        return 0

    font_path = find_font(args.font)
    with open(font_path, "rb") as f:
        print("原始字型：%s（sha256 %s…）" % (font_path, hashlib.sha256(f.read()).hexdigest()[:16]))
    src_cmap = font_cmap(font_path)
    limit = int(args.max_kb * 1024)

    must = base | data_full
    blob = make_subset(font_path, ordered(must))
    over = False
    if len(blob) > limit and data_slim != data_full:
        print("第 1、2 層已 %.1f KB，超過上限；第 2 層縮成只收短名稱與景點名。" % (len(blob) / 1024))
        must = base | data_slim
        blob = make_subset(font_path, ordered(must))
    if len(blob) > limit:
        over = True
        print("警告：必收字集就有 %.1f KB，超過上限 %.0f KB。" % (len(blob) / 1024, args.max_kb))

    extra_n = extra_total = 0
    if not args.no_research and not over:
        ranked, nfiles = research_ranked()
        pool = [c for c in list(KANA) + ranked if c not in must and ord(c) in src_cmap]
        extra_total = len(pool)
        if pool:
            lo, hi, best = 0, len(pool), (0, blob)          # 二分搜尋：上限內最多能補幾個字
            trial = make_subset(font_path, ordered(must | set(pool)))
            if len(trial) <= limit:
                best = (len(pool), trial)
            else:
                while lo < hi:
                    mid = (lo + hi + 1) // 2
                    trial = make_subset(font_path, ordered(must | set(pool[:mid])))
                    if len(trial) <= limit:
                        lo, best = mid, (mid, trial)
                    else:
                        hi = mid - 1
            extra_n, blob = best
            must = must | set(pool[:extra_n])
            print("補字：假名＋research/ %d 個檔案，候選 %d 個字元，上限內補進 %d 個。" % (nfiles, extra_total, extra_n))

    text = ordered(must)
    got = font_cmap(blob)
    absent = ordered(c for c in text if ord(c) not in got and c != " ")
    os.makedirs(os.path.dirname(OUT_FONT), exist_ok=True)
    with open(OUT_FONT, "wb") as f:
        f.write(blob)
    with io.open(OUT_CHARS, "w", encoding="utf-8", newline="\n") as f:
        f.write("".join(c for c in text if ord(c) in got or c == " ") + "\n")

    han_n = sum(1 for c in text if is_han(c) and ord(c) in got)
    print("寫出 %s：%.1f KB（上限 %.0f KB）" % (os.path.relpath(OUT_FONT, ROOT), len(blob) / 1024, args.max_kb))
    print("涵蓋 %d 個字元，其中漢字 %d 個；字集清單在 %s" % (len(got & {ord(c) for c in text}), han_n, os.path.relpath(OUT_CHARS, ROOT)))
    if absent:
        print("原始字型沒有這些字（會退回系統字）：%s" % absent)
    need = ordered(c for c in (ui | data_full) if ord(c) not in got)
    if need:
        print("警告：介面或資料用到、但子集沒有的字：%s" % need)
    return 1 if (over or need) else 0


if __name__ == "__main__":
    sys.exit(main())
