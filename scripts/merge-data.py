#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把分區檢核的結果合併成網站用的資料檔。

    data/parts/<區>.json        →  data/cameras.json
    data/parts/<區>-spots.json  →  data/spots.json

用法（在專案根目錄）：
    python3 scripts/merge-data.py            # 合併並寫檔
    python3 scripts/merge-data.py --check    # 只驗證、印報告，不寫檔

規則（依 .claude/skills/livecam-data-audit 第 1 節）：
  * 每筆攝影機逐條驗證；不合格的列出原因並排除，不中斷。
  * 相同 videoId 或 imageUrl 只留第一筆（依檔名、檔內順序），其餘報告後排除。
  * 景點的 cameraIds 只留下真的存在於合併結果裡的攝影機；hasCamera 依結果重算。
  * 分組必須雙向一致：每台攝影機恰好被一個景點的 cameraIds 列到，而且它的 spot 就是那個景點的 id。
    「一台被多個景點列到」「沒被任何景點列到」「spot 沒填、指向不存在的景點、或與列到它的景點不同」
    「兩個景點座標完全相同」「seeAlso 指向不存在的景點」都算分組錯誤：列出原因、以結束碼 1 結束
    （資料仍照常寫出，方便對照；但有分組錯誤的資料不可上線）。
  * 沒列在規格裡的欄位原樣保留（含選填的 visitorNote、seeAlso）。
  * 輸出依 區域 → 地區 → id 排序，2 格縮排，UTF-8，結尾換行。
結束碼：0＝全部合格；1＝有任何一筆被排除、去重、cameraIds 被移除，或有分組錯誤（合格的資料仍會寫出）；
        2＝找不到輸入或檔案不是合法 JSON。
"""
import argparse
import datetime
import glob
import io
import json
import os
import re
import sys
import unicodedata
from collections import Counter, OrderedDict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# 北海道範圍框（與 livecam-data-audit 第 5 節、前端 HOKKAIDO 常數一致）
LAT_MIN, LAT_MAX, LNG_MIN, LNG_MAX = 41.30, 45.60, 139.30, 145.90
REGIONS = ["道央", "道南", "道北", "道東", "十勝"]
TYPES = ["youtube", "image", "link"]
STATUSES = ["confirmed", "unverified", "seasonal", "retired"]
POLICIES = ["embed", "link-only"]
SCENES = ["市街", "公園", "運河港口", "夜景", "湖", "溫泉", "雪場", "纜車", "動物園", "流冰", "雪原"]
RE_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")
RE_VIDEO = re.compile(r"^[\w-]{11}$", re.ASCII)
RE_CHANNEL = re.compile(r"^UC[\w-]{22}$", re.ASCII)
RE_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

CAM_ORDER = ["id", "name", "nameShort", "scene", "aliases", "region", "area", "spot", "lat", "lng",
             "locationPrecision", "muniCd", "type", "videoId", "channelId", "channelSingleStream",
             "imageUrl", "refreshSec", "sourceUrl", "viewerUrl", "operator", "status", "verifiedAt",
             "seasonal", "seasonMonths", "embedPolicy", "permissionNote", "termsUrl", "viewTarget",
             "subjectLat", "subjectLng", "focus", "tags", "notes", "visitorNote"]
SPOT_ORDER = ["id", "name_zh", "name_ja", "region", "area", "lat", "lng", "aliases", "cameraIds",
              "hasCamera", "note", "seeAlso"]


def nonempty(v):
    return isinstance(v, str) and v.strip() != ""


def is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) != float("inf")


def decimals(v):
    s = repr(float(v))
    return len(s.split(".")[1]) if "." in s and "e" not in s else 0


def display_width(s):
    """以全形字為 1、半形字為 0.5 計算寬度。"""
    return sum(1.0 if unicodedata.east_asian_width(c) in ("W", "F", "A") else 0.5 for c in s)


def check_coords(rec, errs, warns, want_decimals=True):
    lat, lng = rec.get("lat"), rec.get("lng")
    if not is_num(lat) or not is_num(lng):
        errs.append("lat／lng 必須是數字")
        return
    if lat > lng:
        errs.append("lat 大於 lng（%s, %s），疑似經緯度對調" % (lat, lng))
    elif not (LAT_MIN <= lat <= LAT_MAX and LNG_MIN <= lng <= LNG_MAX):
        errs.append("座標 (%s, %s) 不在北海道範圍框內" % (lat, lng))
    # 小數位數只對「標成精確位置」的攝影機有意義：概略／未知的位置本來就是估計值，
    # 景點座標是地區的代表點；而且 JSON 不保留結尾的 0（43.1000 會存成 43.1），對它們提醒只會是誤報。
    if want_decimals and (decimals(lat) < 3 or decimals(lng) < 3):
        warns.append("座標小數不到 3 位（標為 exact 的位置至少要 4 位）")


def parse_date(s):
    if not (isinstance(s, str) and RE_DATE.match(s)):
        return None
    try:
        return datetime.date(int(s[:4]), int(s[5:7]), int(s[8:10]))
    except ValueError:
        return None


def validate_camera(rec, today):
    errs, warns = [], []
    if not (nonempty(rec.get("id")) and RE_ID.match(rec["id"])):
        errs.append("id 必須是英數短名（可含 - 與 _）")
    name = rec.get("name")
    if not isinstance(name, dict):
        errs.append("name 必須是 {zh, ja} 物件")
    else:
        for k in ("zh", "ja"):
            if not nonempty(name.get(k)):
                errs.append("name.%s 不可空" % k)
    check_coords(rec, errs, warns, want_decimals=rec.get("locationPrecision") not in ("approx", "unknown"))

    typ = rec.get("type")
    if typ not in TYPES:
        errs.append("type 必須是 %s 之一（得到 %r）" % ("／".join(TYPES), typ))
    for k in ("videoId", "channelId", "imageUrl"):
        if k in rec and rec[k] is not None and not isinstance(rec[k], str):
            errs.append("%s 必須是字串" % k)
    vid, cid = rec.get("videoId"), rec.get("channelId")
    if isinstance(vid, str) and not RE_VIDEO.match(vid):
        errs.append("videoId 格式不符（需 11 碼英數、- 或 _）：%r" % vid)
    if isinstance(cid, str) and not RE_CHANNEL.match(cid):
        errs.append("channelId 格式不符（需 UC 開頭共 24 碼）：%r" % cid)
    if typ == "youtube" and not (isinstance(vid, str) or isinstance(cid, str)):
        errs.append("type=youtube 需要 videoId 或 channelId 至少一個")
    if "channelSingleStream" in rec and not isinstance(rec["channelSingleStream"], bool):
        errs.append("channelSingleStream 必須是 true／false")
    img = rec.get("imageUrl")
    if typ == "image" and not isinstance(img, str):
        errs.append("type=image 需要 imageUrl")
    if isinstance(img, str) and not img.startswith("https://"):
        errs.append("imageUrl 必須是 https：%r" % img)
    if typ == "image":
        rs = rec.get("refreshSec")
        if not is_num(rs) or rs <= 0:
            errs.append("type=image 需要 refreshSec（正數，秒）")
        elif rs < 60:
            warns.append("refreshSec 小於 60 秒，前端會以 60 秒為下限")

    src = rec.get("sourceUrl")
    if not nonempty(src) or not re.match(r"^https?://[^\s/]+", src):
        errs.append("sourceUrl 必須是網址")
    elif src.startswith("http://"):
        warns.append("sourceUrl 是 http，建議換成 https")
    if not nonempty(rec.get("operator")):
        errs.append("operator 不可空")
    if rec.get("status") not in STATUSES:
        errs.append("status 必須是 %s 之一（得到 %r）" % ("／".join(STATUSES), rec.get("status")))
    d = parse_date(rec.get("verifiedAt"))
    if d is None:
        errs.append("verifiedAt 必須是 YYYY-MM-DD 的有效日期")
    elif d > today:
        errs.append("verifiedAt（%s）在未來" % rec["verifiedAt"])
    if rec.get("embedPolicy") not in POLICIES:
        errs.append("embedPolicy 必須是 embed 或 link-only（得到 %r）" % (rec.get("embedPolicy"),))
    if not nonempty(rec.get("permissionNote")):
        warns.append("沒有 permissionNote（embedPolicy 的依據）")

    # 選填欄位：有填就驗格式
    if "nameShort" in rec and rec["nameShort"] is not None:
        ns = rec["nameShort"]
        if not nonempty(ns):
            errs.append("nameShort 必須是非空字串")
        elif display_width(ns) > 6:
            errs.append("nameShort 超過 6 個全形字：%r" % ns)
    if "scene" in rec and rec["scene"] is not None and rec["scene"] not in SCENES:
        errs.append("scene 必須是 %s 之一（得到 %r）" % ("、".join(SCENES), rec["scene"]))
    if "aliases" in rec and rec["aliases"] is not None:
        al = rec["aliases"]
        if not isinstance(al, list) or not all(isinstance(a, str) for a in al):
            errs.append("aliases 必須是字串陣列")
    if "visitorNote" in rec and rec["visitorNote"] is not None and not isinstance(rec["visitorNote"], str):
        errs.append("visitorNote 必須是字串")
    if "region" in rec and rec["region"] not in REGIONS:
        warns.append("region %r 不是 %s 之一" % (rec.get("region"), "／".join(REGIONS)))
    if rec.get("status") == "seasonal" and not isinstance(rec.get("seasonMonths"), list):
        warns.append("status=seasonal 但沒有 seasonMonths")
    return errs, warns


def validate_spot(rec):
    errs, warns = [], []
    if not (nonempty(rec.get("id")) and RE_ID.match(rec["id"])):
        errs.append("id 必須是英數短名")
    for k in ("name_zh", "name_ja"):
        if not nonempty(rec.get(k)):
            errs.append("%s 不可空" % k)
    check_coords(rec, errs, warns, want_decimals=False)
    for k in ("aliases", "cameraIds", "seeAlso"):
        v = rec.get(k, [])
        if not isinstance(v, list) or not all(isinstance(a, str) for a in v):
            errs.append("%s 必須是字串陣列" % k)
    if rec.get("region") not in REGIONS:
        warns.append("region %r 不是 %s 之一" % (rec.get("region"), "／".join(REGIONS)))
    return errs, warns


def reorder(rec, order):
    out = OrderedDict()
    for k in order:
        if k in rec:
            out[k] = rec[k]
    for k in rec:                      # 未知欄位原樣保留，維持原本的先後
        if k not in out:
            out[k] = rec[k]
    return out


def region_rank(r):
    return REGIONS.index(r) if r in REGIONS else len(REGIONS)


def sort_key(rec):
    return (region_rank(rec.get("region")), str(rec.get("area") or ""), str(rec.get("id")))


def load_part(path, key, problems):
    try:
        with io.open(path, encoding="utf-8") as f:
            doc = json.load(f, object_pairs_hook=OrderedDict)
    except (OSError, ValueError) as e:
        problems.append("%s：讀不到或不是合法 JSON（%s）" % (os.path.basename(path), e))
        return None
    if isinstance(doc, dict) and isinstance(doc.get(key), list):
        doc = doc[key]
    if not isinstance(doc, list):
        problems.append("%s：最外層必須是陣列" % os.path.basename(path))
        return None
    return doc


def dump(path, data):
    text = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with io.open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def label(rec, i):
    rid = rec.get("id") if isinstance(rec, dict) else None
    return rid if isinstance(rid, str) and rid else "第 %d 筆" % (i + 1)


def main():
    ap = argparse.ArgumentParser(description="合併 data/parts/*.json")
    ap.add_argument("--parts", default=os.path.join(ROOT, "data", "parts"), help="輸入資料夾")
    ap.add_argument("--out", default=os.path.join(ROOT, "data"), help="輸出資料夾")
    ap.add_argument("--check", action="store_true", help="只驗證，不寫檔")
    ap.add_argument("--today", help="把今天當成這個日期（YYYY-MM-DD，測試用）")
    args = ap.parse_args()
    # verifiedAt 以日本時間的今天為準
    today = parse_date(args.today) if args.today else (datetime.datetime.utcnow() + datetime.timedelta(hours=9)).date()
    if today is None:
        sys.exit("--today 格式錯誤")

    files = sorted(glob.glob(os.path.join(args.parts, "*.json")))
    cam_files = [p for p in files if not p.endswith("-spots.json")]
    spot_files = [p for p in files if p.endswith("-spots.json")]
    if not files:
        print("找不到任何 %s/*.json，沒有東西可合併。" % args.parts)
        return 2

    file_problems, excluded, dupes, warnings, grouping = [], [], [], [], []

    # ---- 攝影機 ----
    cams, seen_id, seen_vid, seen_img = [], {}, {}, {}
    total_in = 0
    for path in cam_files:
        fn = os.path.basename(path)
        doc = load_part(path, "cameras", file_problems)
        for i, rec in enumerate(doc or []):
            total_in += 1
            if not isinstance(rec, dict):
                excluded.append((fn, "第 %d 筆" % (i + 1), ["不是物件"]))
                continue
            who = label(rec, i)
            errs, warns = validate_camera(rec, today)
            if isinstance(rec.get("id"), str) and rec["id"] in seen_id:
                errs.append("id 與 %s 的另一筆重複" % seen_id[rec["id"]])
            if errs:
                excluded.append((fn, who, errs))
                continue
            vid, img = rec.get("videoId"), rec.get("imageUrl")
            if isinstance(vid, str) and vid in seen_vid:
                dupes.append((fn, who, "videoId %s 與 %s 相同" % (vid, seen_vid[vid])))
                continue
            if isinstance(img, str) and img in seen_img:
                dupes.append((fn, who, "imageUrl 與 %s 相同" % seen_img[img]))
                continue
            seen_id[rec["id"]] = fn
            if isinstance(vid, str):
                seen_vid[vid] = rec["id"]
            if isinstance(img, str):
                seen_img[img] = rec["id"]
            warnings += [(fn, who, w) for w in warns]
            cams.append(reorder(rec, CAM_ORDER))
    cams.sort(key=sort_key)
    cam_ids = {c["id"] for c in cams}

    # ---- 景點 ----
    spots, seen_spot, dangling, spots_in = [], {}, [], 0
    for path in spot_files:
        fn = os.path.basename(path)
        doc = load_part(path, "spots", file_problems)
        for i, rec in enumerate(doc or []):
            spots_in += 1
            if not isinstance(rec, dict):
                excluded.append((fn, "第 %d 筆" % (i + 1), ["不是物件"]))
                continue
            who = label(rec, i)
            errs, warns = validate_spot(rec)
            if isinstance(rec.get("id"), str) and rec["id"] in seen_spot:
                errs.append("id 與 %s 的另一筆重複" % seen_spot[rec["id"]])
            if errs:
                excluded.append((fn, who, errs))
                continue
            seen_spot[rec["id"]] = fn
            rec = OrderedDict(rec)
            rec.setdefault("aliases", [])
            rec.setdefault("note", "")
            keep, seen_here = [], set()
            for cid in rec.get("cameraIds", []):
                if cid in seen_here:
                    continue
                seen_here.add(cid)
                if cid in cam_ids:
                    keep.append(cid)
                else:
                    dangling.append((fn, who, cid))
            rec["cameraIds"] = keep
            rec["hasCamera"] = bool(keep)          # 一律依實際結果重算
            warnings += [(fn, who, w) for w in warns]
            spots.append(reorder(rec, SPOT_ORDER))
    spots.sort(key=sort_key)
    spot_ids = {s["id"] for s in spots}

    # ---- 分組：攝影機的 spot 與景點的 cameraIds 必須雙向一致 ----
    if spot_files:
        listed_by = {}
        for s in spots:
            for cid in s["cameraIds"]:
                listed_by.setdefault(cid, []).append(s["id"])
        for c in cams:
            sp, owners = c.get("spot"), listed_by.get(c["id"], [])
            if len(owners) > 1:
                grouping.append((c["id"], "被多個景點列到：%s" % "、".join(owners)))
            elif not owners:
                grouping.append((c["id"], "沒有任何景點的 cameraIds 列到這台"))
            if not nonempty(sp):
                grouping.append((c["id"], "沒有填 spot（要填所屬景點的 id）"))
            elif sp not in spot_ids:
                grouping.append((c["id"], "spot %r 指向不存在的景點" % sp))
            elif len(owners) == 1 and owners[0] != sp:
                grouping.append((c["id"], "spot 是 %r，但列到它的景點是 %r" % (sp, owners[0])))
        at = {}
        for s in spots:
            at.setdefault((s["lat"], s["lng"]), []).append(s["id"])
        for (lat, lng), ids in sorted(at.items()):
            if len(ids) > 1:
                grouping.append(("景點 " + "、".join(ids), "座標完全相同 (%s, %s)，地圖標記會重疊" % (lat, lng)))
        for s in spots:
            for sid in s.get("seeAlso", []):
                if sid == s["id"] or sid not in spot_ids:
                    grouping.append(("景點 " + s["id"], "seeAlso %r 不是另一個存在的景點" % sid))
    coords = {}
    for c in cams:
        coords.setdefault((c["lat"], c["lng"]), []).append(c["id"])
    for ids in coords.values():
        if len(ids) > 1:
            warnings.append(("", ids[0], "座標與 %s 完全相同" % "、".join(ids[1:])))

    # ---- 報告 ----
    print("合併 %s" % os.path.relpath(args.parts, os.getcwd()))
    print("  攝影機檔 %d 個：%s" % (len(cam_files), "、".join(os.path.basename(p) for p in cam_files) or "無"))
    print("  景點檔   %d 個：%s" % (len(spot_files), "、".join(os.path.basename(p) for p in spot_files) or "無"))
    if file_problems:
        print("\n檔案問題 %d：" % len(file_problems))
        for p in file_problems:
            print("  ✗ " + p)
    if excluded:
        print("\n排除 %d 筆（不合格）：" % len(excluded))
        for fn, who, errs in excluded:
            print("  ✗ %s  [%s]" % (who, fn))
            for e in errs:
                print("      - " + e)
    if dupes:
        print("\n去重 %d 筆（只留先出現的那筆）：" % len(dupes))
        for fn, who, why in dupes:
            print("  ✗ %s  [%s]  %s" % (who, fn, why))
    if dangling:
        print("\n景點指向不存在的攝影機 %d 處（已從 cameraIds 移除）：" % len(dangling))
        for fn, who, cid in dangling:
            print("  ✗ 景點 %s  [%s]  → %s" % (who, fn, cid))
    if grouping:
        print("\n分組錯誤 %d（spot 與景點 cameraIds 不一致，必須修正）：" % len(grouping))
        for who, why in grouping:
            print("  ✗ %s  %s" % (who, why))
    if warnings:
        print("\n提醒 %d（不影響合併）：" % len(warnings))
        for fn, who, w in warnings:
            print("  ⚠ %s  %s" % (who, w))

    def stat(title, key, order=None):
        cnt = Counter(str(c.get(key)) if c.get(key) is not None else "（未填）" for c in cams)
        keys = [k for k in (order or []) if k in cnt] + sorted(k for k in cnt if k not in (order or []))
        print("  %s：%s" % (title, "　".join("%s %d" % (k, cnt[k]) for k in keys) or "—"))

    print("\n攝影機：輸入 %d 筆 → 輸出 %d 筆" % (total_in, len(cams)))
    stat("區域", "region", REGIONS)
    stat("類型", "type", TYPES)
    stat("狀態", "status", STATUSES)
    stat("嵌入", "embedPolicy", POLICIES)
    stat("場景", "scene", SCENES)
    print("景點：輸入 %d 筆 → 輸出 %d 筆（有攝影機 %d、沒有 %d）" % (
        spots_in, len(spots), sum(1 for s in spots if s["hasCamera"]), sum(1 for s in spots if not s["hasCamera"])))

    if args.check:
        print("\n--check：未寫檔。")
    else:
        dump(os.path.join(args.out, "cameras.json"), cams)
        print("\n已寫出 %s" % os.path.relpath(os.path.join(args.out, "cameras.json"), os.getcwd()))
        if spot_files:
            dump(os.path.join(args.out, "spots.json"), spots)
            print("已寫出 %s" % os.path.relpath(os.path.join(args.out, "spots.json"), os.getcwd()))

    if file_problems:
        return 2
    return 1 if (excluded or dupes or dangling or grouping) else 0


if __name__ == "__main__":
    sys.exit(main())
