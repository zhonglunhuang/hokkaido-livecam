#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""檢查 data/cameras.json 每台攝影機的來源是否還活著（Python 版，只用標準函式庫）。

與 scripts/check-links.mjs 功能等價、判斷條件逐條對應；沒有 Node 的機器用這支。
規則出處：.claude/skills/livecam-data-audit 第 9 節；實測依據：research/data-audit.md。

    python3 scripts/check-links.py                    # 全部檢查，結果寫 data/health.json
    python3 scripts/check-links.py --only id1,id2     # 只查指定的攝影機
    python3 scripts/check-links.py --offline          # 只做不連網的格式檢查
    python3 scripts/check-links.py --strict           # 有警告也以結束碼 1 結束
    python3 scripts/check-links.py --ci               # CI 模式：只有硬訊號才讓結束碼為 1
    python3 scripts/check-links.py --local            # 家用網路：所有失敗都算（預設；可蓋過 CI 環境的自動偵測）

結果四種：通過 pass／警告 warn／失敗 fail／被擋 unknown。「被擋」（機器人牆、429、WAF）不是失效，
不累加失敗次數。結束碼：0 沒有失敗；1 有失敗（--strict 時含警告）；2 腳本自身問題
（資料檔壞掉、YouTube 嵌入頁自我測試拿到「缺 Referer」錯誤）。
絕不請求 /watch、/results、/youtubei/、/feeds/。
"""
import argparse
import datetime
import hashlib
import io
import json
import os
import re
import ssl
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# 部署後請改成正式網址（也可用 --site 或環境變數 LIVECAM_SITE 指定）。它會當成 Referer 送給 YouTube 與圖片主機。
DEFAULT_SITE = "https://zhonglunhuang.github.io/hokkaido-livecam/"
SITE_NAME = "hokkaido-livecam"
SELFTEST_VIDEO_ID = "wRYonRnKsKw"       # research/data-audit.md 的實測樣本；只用來確認 Referer 有送出，影片下線也不影響
BROWSER_UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) "
              "Chrome/126.0.0.0 Safari/537.36")

TIMEOUT = 15.0
TIMEOUT_IMAGE = 20.0
TIMEOUT_CHANNEL = 30.0                 # 頻道頁約 1.4 MB
RETRY_DELAYS = (2.0, 6.0)
GLOBAL_CONCURRENCY = 4
GAP_DEFAULT = 1.5
GAP_YT_WEB = 3.0
MAX_PAGE = 64 * 1024
MAX_IMAGE = 5 * 1024 * 1024
MAX_YT_PAGE = 3 * 1024 * 1024
MIN_IMAGE_WARN = 2048
MIN_IMAGE_FAIL = 1024
STRIKE_LIMIT = 3
STRIKE_DAYS = 14
DEAD_FAILS = 3
DEAD_DAYS = 14
RECOUNT_HOURS = 6
BLOCKED_RATIO = 0.30
STALE_VERIFIED_DAYS = 180

LAT_MIN, LAT_MAX, LNG_MIN, LNG_MAX = 41.30, 45.60, 139.30, 145.90
RE_VIDEO = re.compile(r"^[\w-]{11}$", re.ASCII)
RE_CHANNEL = re.compile(r"^UC[\w-]{22}$", re.ASCII)
RE_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TYPES = ("youtube", "image", "link")
STATUSES = ("confirmed", "unverified", "seasonal", "retired")

NOT_FOUND_PHRASES = ("見つかりません", "ページが存在しません")
ENDED_PHRASES = ("公開を終了", "配信を終了", "サービス終了")
BLOCKED_PHRASES = ("アクセス拒否", "Request Rejected", "Access Denied", "Just a moment...")
RE_BAD_PATH = re.compile(r"(^|/)(err(or)?[-_]?404|404(\.html?)?|not[-_]?found|error)(/|\.|$)", re.I)

# 這些代碼是「硬訊號」：CI 模式下只有它們會讓結束碼為 1
HARD_CODES = {"STATIC", "YT_NOT_FOUND", "YT_EMBED_DISABLED", "IMG_NOT_FOUND", "LINK_NOT_FOUND"}

ORDER = {"pass": 0, "warn": 1, "unknown": 2, "fail": 3}
LABEL = {"pass": "通過", "warn": "警告", "unknown": "被擋", "fail": "失敗"}


class ScriptError(Exception):
    """腳本自身的問題（結束碼 2）。"""


# --------------------------------------------------------------------------- 純函式（.mjs 版逐條對應）

def parse_embed(html):
    """解析 /embed/<id> 頁的 previewPlayabilityStatus。只比對鍵名，不比對會隨語系變的文字。"""
    info = {"status": None, "live": False, "duration": None, "endscreen": False,
            "playableInEmbed": False, "missingReferrer": "MISSING_REFERRER" in html, "videoId": None}
    m = re.search(r'"VIDEO_ID":"([^"]*)"', html)
    if m:
        info["videoId"] = m.group(1)
    data = None
    m = re.search(r'"embedded_player_response":"((?:[^"\\]|\\.)*)"', html)
    if m:
        try:
            data = json.loads(json.loads('"' + m.group(1) + '"'))
        except ValueError:
            data = None
    if isinstance(data, dict):
        st = data.get("previewPlayabilityStatus")
        if isinstance(st, dict):
            text = json.dumps(st)
            info["status"] = st.get("status") if isinstance(st.get("status"), str) else None
            info["live"] = "liveStreamability" in st
            info["endscreen"] = '"displayEndscreen": true' in text
            info["playableInEmbed"] = st.get("playableInEmbed") is True
            if '"Error 153"' in text:
                info["missingReferrer"] = True
        flags = data.get("videoFlags")
        if isinstance(flags, dict) and flags.get("playableInEmbed") is True:
            info["playableInEmbed"] = True
        try:
            dur = data["embedPreview"]["thumbnailPreviewRenderer"]["videoDurationSeconds"]
            info["duration"] = str(dur)
        except (KeyError, TypeError):
            pass
    else:
        un = html.replace('\\"', '"')                    # 後備：結構變了就退回字串比對
        m = re.search(r'"previewPlayabilityStatus":\{"status":"([A-Z_]+)"', un)
        if m:
            info["status"] = m.group(1)
            info["live"] = '"liveStreamabilityRenderer"' in un
            info["endscreen"] = '"displayEndscreen":true' in un
            info["playableInEmbed"] = '"playableInEmbed":true' in un
            d = re.search(r'"videoDurationSeconds":"(\d+)"', un)
            info["duration"] = d.group(1) if d else None
    return info


def classify_embed(info):
    """回傳 live／ended_archive／ended_gone／embed_disabled／scheduled／private／error／
    missing_referrer／unknown／other 之一。"""
    if info["missingReferrer"]:
        return "missing_referrer"
    st = info["status"]
    if st is None:
        return "unknown"
    if st == "OK":
        if info["endscreen"] or (info["duration"] not in (None, "0")):
            return "ended_archive"
        return "live" if info["live"] else "ended_archive"
    if st == "LIVE_STREAM_OFFLINE":
        return "scheduled"
    if st == "UNPLAYABLE":
        return "ended_gone" if info["playableInEmbed"] else "embed_disabled"
    if st == "LOGIN_REQUIRED":
        return "private"
    if st == "ERROR":
        return "error"
    return "other"


def parse_channel_live(html):
    """解析 /channel/<UC…>/live：canonical 指向哪裡、是否真的在直播。"""
    # 預定直播的頁面也帶 "isLive":true，但同時有 "isUpcoming":true（2026-12-12 實測）；那不算正在直播
    out = {"videoId": None, "isLive": '"isLive":true' in html and '"isUpcoming":true' not in html, "toChannel": False,
           "missing": False, "hasCanonical": False}
    m = re.search(r'<link rel="canonical" href="([^"]+)"', html)
    if m:
        out["hasCanonical"] = True
        v = re.search(r"[?&]v=([\w-]{11})", m.group(1))
        if v:
            out["videoId"] = v.group(1)
        elif "/channel/" in m.group(1) or "/@" in m.group(1):
            out["toChannel"] = True
    elif "alertRenderer" in html:
        out["missing"] = True
    return out


def is_youtube_block(status, final_url):
    host = urllib.parse.urlsplit(final_url or "").netloc.lower()
    return status == 429 or "google.com/sorry" in (final_url or "") or host == "consent.youtube.com"


def sniff_image(body):
    if body[:3] == b"\xff\xd8\xff":
        return "jpeg"
    if body[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if body[:4] == b"GIF8":
        return "gif"
    if body[:4] == b"RIFF" and body[8:12] == b"WEBP":
        return "webp"
    return None


def norm_url(u):
    p = urllib.parse.urlsplit(u)
    host = p.netloc.lower()
    if host.startswith("www."):
        host = host[4:]
    path = re.sub(r"/(index\.(html?|php))?$", "", p.path)
    return host, path, p.query


RE_LANG_SEG = re.compile(r"^/(en|ja|jp|zh|zh-tw|zh-cn|ko)(?=/|$)", re.I)
LANG_PARAMS = ("lang", "hl", "locale")


def strip_lang(path, query):
    """拿掉語系路徑段（/en/…）與語系參數（?lang=en），用來認出「只是轉到語系版」的轉址。"""
    path = RE_LANG_SEG.sub("", path)
    query = "&".join(kv for kv in query.split("&") if kv and kv.split("=")[0].lower() not in LANG_PARAMS)
    return path, query


def compare_final_url(requested, final):
    """回傳 (level, code, msg) 或 None（網址沒變）。"""
    rh, rp, rq = norm_url(requested)
    fh, fp, fq = norm_url(final)
    if (rh, rp, rq) == (fh, fp, fq):
        return None
    if rh == fh and strip_lang(rp, rq) == strip_lang(fp, fq):
        return None                                        # 只是依我們送的 Accept-Language: en 轉到語系版，不是搬家
    if RE_BAD_PATH.search(fp) and not RE_BAD_PATH.search(rp):
        return ("fail", "LINK_SOFT404", "被導到錯誤頁 %s" % final)
    if fp == "" and rp != "":
        return ("fail", "LINK_TO_HOME", "被導到首頁 %s" % final)
    if rh == fh:
        return ("warn", "LINK_REDIRECT", "同站轉址，請更新網址 → %s" % final)
    return ("warn", "LINK_REDIRECT", "轉到別的網站，請人工確認 → %s" % final)


def decode_body(body, content_type):
    m = re.search(r"charset=[\"']?([\w-]+)", content_type or "", re.I)
    if not m:
        m = re.search(r"charset=[\"']?([\w-]+)", body[:2048].decode("ascii", "replace"), re.I)
    enc = m.group(1) if m else "utf-8"
    try:
        return body.decode(enc, "replace")
    except LookupError:
        return body.decode("utf-8", "replace")


def frameable_from(headers):
    xfo = (headers.get("x-frame-options") or "").lower()
    if "deny" in xfo or "sameorigin" in xfo:
        return False
    for csp in headers.get("_csp", []):
        if "frame-ancestors" in csp.lower():
            return False
    return True


def add_cache_buster(url, refresh_sec, now_ts):
    step = max(60, int(refresh_sec or 60))
    t = int(now_ts // step * step)
    return url + ("&" if "?" in url else "?") + "t=%d" % t


def off_season(cam, month):
    months = cam.get("seasonMonths")
    return isinstance(months, list) and len(months) > 0 and month not in months


def parse_http_date(s):
    try:
        from email.utils import parsedate_to_datetime
        d = parsedate_to_datetime(s)
        return d.timestamp() if d else None
    except (TypeError, ValueError):
        return None


def static_checks(cams, today):
    """不連網的檢查。回傳 {index: [(level, msg)]}。"""
    out = {i: [] for i in range(len(cams))}
    seen, coords = {}, {}
    for i, c in enumerate(cams):
        add = out[i].append
        if not isinstance(c, dict):
            add(("fail", "不是物件"))
            continue
        cid = c.get("id")
        if not isinstance(cid, str) or not cid:
            add(("fail", "缺 id"))
        elif cid in seen:
            add(("fail", "id 重複"))
        else:
            seen[cid] = i
        name = c.get("name")
        if not (isinstance(name, dict) and name.get("zh") and name.get("ja")):
            add(("fail", "name.zh／name.ja 不可空"))
        for k in ("operator",):
            if not c.get(k):
                add(("fail", "缺 %s" % k))
        if c.get("status") not in STATUSES:
            add(("fail", "status 不在允許值內"))
        if c.get("embedPolicy") not in ("embed", "link-only"):
            add(("fail", "embedPolicy 不在允許值內"))
        typ = c.get("type")
        if typ not in TYPES:
            add(("fail", "type 不在允許值內"))
        vid, ch = c.get("videoId"), c.get("channelId")
        if vid is not None and not (isinstance(vid, str) and RE_VIDEO.match(vid)):
            add(("fail", "videoId 格式不符"))
        if ch is not None and not (isinstance(ch, str) and RE_CHANNEL.match(ch)):
            add(("fail", "channelId 格式不符"))
        if typ == "youtube" and not vid and not ch:
            add(("fail", "youtube 類需要 videoId 或 channelId"))
        img = c.get("imageUrl")
        if typ == "image":
            if not isinstance(img, str) or not img:
                add(("fail", "image 類需要 imageUrl"))
            rs = c.get("refreshSec")
            if not isinstance(rs, (int, float)) or isinstance(rs, bool) or rs <= 0:
                add(("fail", "image 類需要 refreshSec"))
        if isinstance(img, str) and img.startswith("http://"):
            add(("fail", "imageUrl 是 http，必須是 https"))
        src = c.get("sourceUrl")
        if not isinstance(src, str) or not re.match(r"^https?://", src):
            add(("fail", "sourceUrl 必須是網址"))
        elif src.startswith("http://"):
            add(("warn", "sourceUrl 是 http"))
        lat, lng = c.get("lat"), c.get("lng")
        num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
        if not num(lat) or not num(lng):
            add(("fail", "lat／lng 必須是數字"))
        elif lat > lng:
            add(("fail", "lat 大於 lng，疑似經緯度對調"))
        elif not (LAT_MIN <= lat <= LAT_MAX and LNG_MIN <= lng <= LNG_MAX):
            add(("fail", "座標不在北海道範圍框內"))
        else:
            coords.setdefault((lat, lng), []).append(i)
        va = c.get("verifiedAt")
        d = None
        if isinstance(va, str) and RE_DATE.match(va):
            try:
                d = datetime.date(int(va[:4]), int(va[5:7]), int(va[8:10]))
            except ValueError:
                d = None
        if d is None:
            add(("fail", "verifiedAt 不是有效日期"))
        elif d > today:
            add(("fail", "verifiedAt 在未來"))
        elif (today - d).days > STALE_VERIFIED_DAYS:
            add(("warn", "verifiedAt 已超過 %d 天" % STALE_VERIFIED_DAYS))
    for idxs in coords.values():
        if len(idxs) > 1:
            for i in idxs:
                out[i].append(("warn", "座標與另一台完全相同"))
    return out


def next_health(prev, level, now_iso, strike):
    """由上一次的紀錄與這次的結果算出新的 health。level＝pass／warn／fail／unknown。"""
    h = dict(prev or {})
    counts = counts_as_new_run(prev, now_iso)
    h["lastCheckedAt"] = now_iso
    h.setdefault("failCount", 0)
    if level == "unknown":
        h["health"] = "unknown"                      # 不累加失敗次數
        return h
    if strike:
        h["softCount"] = int(h.get("softCount") or 0) + (1 if counts else 0)
        h.setdefault("softSince", now_iso)
    else:
        h.pop("softCount", None)
        h.pop("softSince", None)
    if level == "fail":
        h["failCount"] = max(1, int(h.get("failCount") or 0) + (1 if counts else 0))
        h.setdefault("firstFailAt", now_iso)
        days = days_between(h["firstFailAt"], now_iso)
        h["health"] = "dead" if (h["failCount"] >= DEAD_FAILS or days > DEAD_DAYS) else "offline"
    else:
        h["failCount"] = 0
        h.pop("firstFailAt", None)
        h["health"] = "ok" if level == "pass" else "degraded"
        if level == "pass":
            h["lastOkAt"] = now_iso
    return h


def counts_as_new_run(prev, now_iso):
    """連續失敗的次數以「次／天」計：距上次檢查不到 6 小時的重跑不累加（避免手動連跑幾次就判死）。"""
    last = (prev or {}).get("lastCheckedAt")
    return last is None or days_between(last, now_iso) * 24 >= RECOUNT_HOURS


def days_between(a_iso, b_iso):
    try:
        fmt = "%Y-%m-%dT%H:%M:%SZ"
        a = datetime.datetime.strptime(a_iso, fmt)
        b = datetime.datetime.strptime(b_iso, fmt)
        return (b - a).total_seconds() / 86400.0
    except (TypeError, ValueError):
        return 0.0


def strike_expired(prev, now_iso):
    """這次再記一次「軟失敗」的話，是否已達連續 3 次或超過 14 天。"""
    count = int((prev or {}).get("softCount") or 0) + (1 if counts_as_new_run(prev, now_iso) else 0)
    since = (prev or {}).get("softSince")
    return count >= STRIKE_LIMIT or (since is not None and days_between(since, now_iso) > STRIKE_DAYS)


# --------------------------------------------------------------------------- 網路層

class Net(object):
    def __init__(self, site, dump_dir=None):
        self.site = site
        self.ua = "Mozilla/5.0 (compatible; %s-linkcheck/1.0; +%s)" % (SITE_NAME, site)
        self.lanes = {}
        self.lanes_lock = threading.Lock()
        self.global_sem = threading.Semaphore(GLOBAL_CONCURRENCY)
        self.yt_web_blocked = False
        self.requests = 0
        self.dump_dir = dump_dir
        self.ctx = ssl.create_default_context()

    def _lane(self, name):
        with self.lanes_lock:
            if name not in self.lanes:
                self.lanes[name] = {"lock": threading.Lock(), "last": 0.0}
            return self.lanes[name]

    def get(self, url, lane=None, gap=GAP_DEFAULT, headers=None, max_bytes=MAX_PAGE, timeout=TIMEOUT,
            retry_429=True, dump=None):
        """GET 一個網址。回傳 dict：status、url（最終網址）、headers、body、error（timeout／tls／network／None）。"""
        lane = lane or urllib.parse.urlsplit(url).netloc.lower()
        ln = self._lane(lane)
        hdrs = {"User-Agent": self.ua, "Accept-Language": "en", "Accept": "*/*"}
        hdrs.update(headers or {})
        res = None
        for attempt in range(len(RETRY_DELAYS) + 1):
            with ln["lock"]:                                  # 每個主機同時只有一個請求
                wait = ln["last"] + gap - time.time()
                if wait > 0:
                    time.sleep(wait)
                with self.global_sem:
                    res = self._once(url, hdrs, max_bytes, timeout)
                ln["last"] = time.time()
            self.requests += 1
            st = res["status"]
            retry = res["error"] in ("timeout", "network") or (st is not None and st >= 500) or (st == 429 and retry_429)
            if not retry or attempt >= len(RETRY_DELAYS):
                break
            time.sleep(RETRY_DELAYS[attempt])
        if dump and self.dump_dir and res["body"]:
            with open(os.path.join(self.dump_dir, dump), "wb") as f:
                f.write(res["body"])
        return res

    def _once(self, url, hdrs, max_bytes, timeout):
        out = {"status": None, "url": url, "headers": {}, "body": b"", "error": None, "errorText": ""}
        req = urllib.request.Request(url, headers=hdrs, method="GET")
        try:
            try:
                resp = urllib.request.urlopen(req, timeout=timeout, context=self.ctx)
            except urllib.error.HTTPError as e:
                resp = e
            out["status"] = resp.getcode()
            out["url"] = resp.geturl()
            h = {k.lower(): v for k, v in resp.headers.items()}
            h["_csp"] = resp.headers.get_all("Content-Security-Policy") or []
            out["headers"] = h
            deadline = time.time() + timeout
            chunks, size = [], 0
            while size < max_bytes and time.time() < deadline:
                chunk = resp.read(min(65536, max_bytes - size))
                if not chunk:
                    break
                chunks.append(chunk)
                size += len(chunk)
            out["body"] = b"".join(chunks)
            resp.close()
        except Exception as e:  # noqa: BLE001 —— 任何網路層例外都歸類後回傳
            reason = getattr(e, "reason", e)
            text = "%s: %s" % (type(reason).__name__, reason)
            out["errorText"] = text
            if re.search(r"PROTOCOL_VERSION|UNSUPPORTED_PROTOCOL|NO_PROTOCOLS_AVAILABLE", text, re.I):
                out["error"] = "tls-local"                 # 本機 TLS 函式庫太舊（例如 macOS 內建 Python 的 LibreSSL 沒有 TLS 1.3）
            elif isinstance(reason, (ssl.SSLError, ssl.CertificateError)) and "timed out" not in text:
                out["error"] = "tls"
            elif "timed out" in text.lower() or isinstance(reason, TimeoutError):
                out["error"] = "timeout"
            else:
                out["error"] = "network"
        return out

    # ---- YouTube 專用：兩條車道（oEmbed 1.5 秒、網頁 3 秒）
    def yt_oembed(self, vid):
        url = ("https://www.youtube.com/oembed?url=" +
               urllib.parse.quote("https://www.youtube.com/watch?v=" + vid, safe="") + "&format=json")
        return self.get(url, lane="yt-oembed", gap=GAP_DEFAULT, max_bytes=MAX_PAGE)

    def yt_web(self, url, timeout=TIMEOUT, dump=None):
        """YouTube 網頁（嵌入頁、頻道頁）。一旦遇到機器人牆，本次不再送這類請求。"""
        if self.yt_web_blocked:
            return None
        res = self.get(url, lane="yt-web", gap=GAP_YT_WEB, headers={"Referer": self.site},
                       max_bytes=MAX_YT_PAGE, timeout=timeout, retry_429=False, dump=dump)
        if is_youtube_block(res["status"], res["url"]):
            self.yt_web_blocked = True
            return None
        return res


# --------------------------------------------------------------------------- 各類檢查

def chk(name, level, code, msg, **extra):
    d = {"name": name, "level": level, "code": code, "msg": msg}
    d.update(extra)
    return d


class Checker(object):
    def __init__(self, net, prev_health, now, opts):
        self.net = net
        self.prev = prev_health
        self.now = now
        self.now_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
        self.month = (now + datetime.timedelta(hours=9)).month      # 季節以日本時間為準
        self.opts = opts
        self.page_cache = {}
        self.page_locks = {}
        self.cache_lock = threading.Lock()

    # ---- 軟失敗：前兩次警告、第三次（或 14 天後）起失敗；非當季一律通過
    def soft(self, cam, name, code, msg, **extra):
        if off_season(cam, self.month):
            return chk(name, "pass", "OFF_SEASON", "非當季（%s）" % msg, offSeason=True, **extra)
        if strike_expired(self.prev.get(cam["id"]), self.now_iso):
            return chk(name, "fail", code, msg + "（已連續 %d 次或超過 %d 天）" % (STRIKE_LIMIT, STRIKE_DAYS),
                       strike=True, **extra)
        return chk(name, "warn", code, msg, strike=True, **extra)

    def check_camera(self, cam):
        res = {"id": cam["id"], "type": cam["type"], "checks": []}
        t0 = time.time()
        if cam["type"] == "youtube":
            self.check_youtube(cam, res)
        elif cam["type"] == "image":
            self.check_image(cam, res)
        src = cam.get("sourceUrl")
        if isinstance(src, str):
            host = urllib.parse.urlsplit(src).netloc.lower()
            if host.endswith("youtube.com") or host == "youtu.be":
                # 不抓 YouTube 的 /watch 頁（會被擋）。type=youtube 的已由 oEmbed＋嵌入頁涵蓋；
                # 外連到 YouTube 的（link／image）另外用頻道 /live 頁或 oEmbed 檢查，否則會一項都沒查就算通過。
                if cam["type"] != "youtube":
                    self.check_youtube_link(cam, src, res)
            else:
                c = dict(self.check_page(src))
                if cam["type"] != "link" and c["level"] == "fail":
                    c["level"] = "warn"                        # 來源頁壞了但畫面本身正常 → 只算警告
                    c["msg"] = "來源頁：" + c["msg"]
                elif cam["type"] != "link" and c["level"] == "unknown":
                    c["level"] = "pass"                        # 來源頁查不出來，但畫面本身已另外檢查 → 不讓整台變成「被擋」
                    c["code"] = "SOURCE_UNCHECKED"
                    c["msg"] = "來源頁查不出來（%s）；畫面本身已另外檢查" % c["msg"]
                c["name"] = "source"
                if "frameable" in c:
                    res["frameable"] = c["frameable"]
                res["checks"].append(c)
        res["durationMs"] = int((time.time() - t0) * 1000)
        return res

    # ---- YouTube
    def check_youtube(self, cam, res):
        vid, ch = cam.get("videoId"), cam.get("channelId")
        link_only = cam.get("embedPolicy") == "link-only"
        rotates = "id-rotates" in (cam.get("tags") or [])
        prev = self.prev.get(cam["id"]) or {}
        add = res["checks"].append
        video_state = None

        if vid:
            o = self.net.yt_oembed(vid)
            st = o["status"]
            stop = False
            if st == 200:
                try:
                    meta = json.loads(o["body"].decode("utf-8", "replace"))
                except ValueError:
                    meta = {}
                if meta.get("title"):
                    author = meta.get("author_name")
                    res["authorName"] = author
                    expect = cam.get("channelName") or prev.get("authorName")
                    if author and expect and author != expect:
                        add(chk("oembed", "warn", "YT_AUTHOR_CHANGED", "頻道名稱與紀錄不符：%s → %s" % (expect, author)))
                    else:
                        add(chk("oembed", "pass", "OK", "影片存在且可嵌入"))
                elif off_season(cam, self.month):
                    add(chk("oembed", "pass", "OFF_SEASON", "非當季（oEmbed 沒有標題）", offSeason=True))
                else:
                    add(chk("oembed", "warn", "YT_NO_TITLE", "oEmbed 沒有標題（多半已結束或尚未開始）"))
            elif st in (401, 403):
                if link_only:
                    add(chk("oembed", "pass", "OK", "擁有者不開放嵌入（本筆已是 link-only）"))
                else:
                    add(chk("oembed", "fail", "YT_EMBED_DISABLED", "oEmbed %d：不能嵌入或不公開 → 改 link-only" % st))
                stop = True
            elif st in (404, 400):
                add(chk("oembed", "fail", "YT_NOT_FOUND", "oEmbed %d：影片不存在" % st))
                stop = True
            else:
                add(chk("oembed", "unknown", "YT_OEMBED_UNAVAILABLE",
                        "oEmbed 暫時查不到（%s）" % (st or o["error"])))

            if not stop:
                video_state = self.check_embed_page(cam, vid, res, rotates)
                t = self.net.get("https://i.ytimg.com/vi/%s/hqdefault_live.jpg" % vid, max_bytes=2048)
                if t["status"] == 404:
                    add(chk("thumbnail", "warn", "YT_THUMB_404", "縮圖 hqdefault_live.jpg 回 404"))

        # 頻道：沒有 videoId、宣告為單一直播、影片不在直播中，或加了 --channels 時才查（頻道頁每次約 1.4 MB）
        need_channel = bool(ch) and (not vid or cam.get("channelSingleStream") is True
                                     or video_state in ("ended_archive", "ended_gone", "scheduled", "error", "private")
                                     or self.opts.channels)
        if need_channel:
            self.check_channel(cam, ch, vid, video_state, res, rotates)

    def check_embed_page(self, cam, vid, res, rotates):
        add = res["checks"].append
        page = self.net.yt_web("https://www.youtube.com/embed/%s?hl=en" % vid, dump="embed-%s.html" % vid)
        if page is None:
            add(chk("embed", "unknown", "YT_BLOCKED", "YouTube 網頁請求被擋，本次無法判斷是否直播中"))
            return None
        if page["status"] != 200:
            add(chk("embed", "unknown", "YT_EMBED_HTTP", "嵌入頁回 %s" % (page["status"] or page["error"])))
            return None
        info = parse_embed(page["body"].decode("utf-8", "replace"))
        state = classify_embed(info)
        streams = "https://www.youtube.com/channel/%s/streams" % cam["channelId"] if cam.get("channelId") else None
        if state == "missing_referrer":
            raise ScriptError("嵌入頁回「缺 Referer」（Error 153）：Referer 沒有送出，這是腳本的問題")
        if state == "live":
            add(chk("embed", "pass", "OK", "直播中"))
        elif state in ("ended_archive", "ended_gone"):
            what = "直播已結束（變成錄影）" if state == "ended_archive" else "直播已結束且沒有存檔"
            if rotates and streams:
                add(self.soft(cam, "embed", "YT_ID_ROTATED", "需更新 ID：%s。到 %s 找新的影片 ID" % (what, streams),
                              needsNewId=True))
            elif state == "ended_archive":
                add(self.soft(cam, "embed", "YT_ENDED", what))
            elif off_season(cam, self.month):
                add(chk("embed", "pass", "OFF_SEASON", "非當季（%s）" % what, offSeason=True))
            else:
                add(chk("embed", "fail", "YT_UNPLAYABLE", what))
        elif state == "scheduled":
            if off_season(cam, self.month):
                add(chk("embed", "pass", "OFF_SEASON", "非當季（尚未開播）", offSeason=True))
            else:
                add(chk("embed", "warn", "YT_SCHEDULED", "已排程、尚未開播（LIVE_STREAM_OFFLINE）"))
        elif state == "embed_disabled":
            if cam.get("embedPolicy") == "link-only":
                add(chk("embed", "pass", "OK", "擁有者關閉嵌入（本筆已是 link-only）"))
            else:
                add(chk("embed", "fail", "YT_UNPLAYABLE", "嵌入頁 UNPLAYABLE：擁有者關閉嵌入 → 改 link-only"))
        elif state == "private":
            add(chk("embed", "fail", "YT_PRIVATE", "私人影片（LOGIN_REQUIRED）"))
        elif state == "error":
            add(chk("embed", "fail", "YT_ERROR", "嵌入頁 ERROR：影片無法播放"))
        elif state == "unknown":
            add(chk("embed", "unknown", "YT_PARSE", "嵌入頁找不到狀態標記（YouTube 可能改版）"))
        else:
            add(chk("embed", "warn", "YT_STATUS_OTHER", "未預期的狀態 %s" % info["status"]))
        return state

    def check_channel(self, cam, ch, vid, video_state, res, rotates):
        add = res["checks"].append
        page = self.net.yt_web("https://www.youtube.com/channel/%s/live?hl=en" % ch, timeout=TIMEOUT_CHANNEL,
                               dump="channel-%s.html" % ch)
        if page is None:
            add(chk("channel", "unknown", "YT_BLOCKED", "YouTube 網頁請求被擋，無法查頻道目前的直播"))
            return
        if page["status"] == 404:
            add(chk("channel", "fail", "YT_CHANNEL_NOT_FOUND", "頻道不存在（404）"))
            return
        if page["status"] != 200:
            add(chk("channel", "unknown", "YT_CHANNEL_HTTP", "頻道頁回 %s" % (page["status"] or page["error"])))
            return
        info = parse_channel_live(page["body"].decode("utf-8", "replace"))
        live_id = info["videoId"] if (info["videoId"] and info["isLive"]) else None
        if info["missing"]:
            add(chk("channel", "fail", "YT_CHANNEL_NOT_FOUND", "頻道不存在"))
        elif live_id:
            res["resolvedVideoId"] = live_id
            if vid and live_id != vid and video_state in ("ended_archive", "ended_gone", "error", "private"):
                single = cam.get("channelSingleStream") is True
                res["suggestedVideoId"] = live_id
                add(chk("channel", "warn", "YT_ROTATED", "videoId 已輪替：%s → %s%s" % (
                    vid, live_id, "" if single else "（頻道可能同時有多個直播，請人工確認是不是同一台）")))
            else:
                add(chk("channel", "pass", "OK", "頻道目前的直播是 %s" % live_id))
        elif info["videoId"]:
            add(chk("channel", "warn", "YT_CHANNEL_UPCOMING", "頻道只有尚未開播的預定直播 %s" % info["videoId"]))
        elif info["toChannel"]:
            if vid and video_state == "live":
                add(chk("channel", "warn", "YT_CHANNEL_NO_LIVE", "頻道頁沒有指到直播（但 videoId 正在直播）"))
            else:
                add(self.soft(cam, "channel", "YT_CHANNEL_NO_LIVE", "頻道目前沒有直播"))
        else:
            add(chk("channel", "unknown", "YT_PARSE", "頻道頁找不到 canonical（YouTube 可能改版）"))

        if cam.get("channelSingleStream") is True:
            page = self.net.yt_web("https://www.youtube.com/embed/live_stream?channel=%s&hl=en" % ch)
            if page is None or page["status"] != 200:
                add(chk("channel-embed", "unknown", "YT_BLOCKED", "無法檢查頻道模式嵌入"))
                return
            e = parse_embed(page["body"].decode("utf-8", "replace"))
            if classify_embed(e) == "missing_referrer":
                raise ScriptError("頻道嵌入頁回「缺 Referer」（Error 153）")
            if e["status"] == "OK" and e["videoId"] and e["videoId"] != "live_stream":
                add(chk("channel-embed", "pass", "OK", "頻道模式可播放（%s）" % e["videoId"]))
                # 網站對這台用頻道模式播放，寫死的 videoId 過期不影響觀看：不讓它把整台降成警告
                # （這類頻道每 12–24 小時換一次 ID，否則每天都會被誤標）。建議的新 ID 仍留在報告裡。
                for c in res["checks"]:
                    if c["level"] == "warn" and c["code"] in ("YT_ENDED", "YT_ID_ROTATED", "YT_ROTATED", "YT_NO_TITLE"):
                        c["level"] = "pass"
                        c["msg"] += "（頻道模式可播放，不影響觀看）"
                        c.pop("strike", None)
                        c.pop("needsNewId", None)
            elif live_id:
                add(chk("channel-embed", "fail", "YT_CHANNEL_MODE_BROKEN",
                        "頻道有直播但頻道模式嵌入無法播放（同時有多個直播，或 YouTube 不支援）→ 改存 videoId"))
            else:
                add(chk("channel-embed", "warn", "YT_CHANNEL_MODE_IDLE", "頻道模式嵌入目前無法播放（頻道沒有直播）"))

    # ---- 外連到 YouTube 的來源（type 不是 youtube；多半是擁有者關閉嵌入的直播）
    def check_youtube_link(self, cam, src, res):
        add = res["checks"].append
        parts = urllib.parse.urlsplit(src)
        m = re.match(r"^/channel/(UC[\w-]{22})(?:/live)?/?$", parts.path, re.ASCII)
        ch = m.group(1) if m else cam.get("channelId")
        if not (isinstance(ch, str) and RE_CHANNEL.match(ch)):
            ch = None
        if parts.netloc.lower() == "youtu.be":
            vid = parts.path.strip("/")
        else:
            vid = (urllib.parse.parse_qs(parts.query).get("v") or [None])[0]
        if not (isinstance(vid, str) and RE_VIDEO.match(vid)):
            vid = None
        if not ch and not vid:
            add(chk("link", "unknown", "LINK_YT_UNCHECKED",
                    "來源是 YouTube 網址，但不是 /channel/UC…/live 或 watch?v=，無法自動檢查"))
            return
        if vid:
            o = self.net.yt_oembed(vid)
            st = o["status"]
            if st in (404, 400):
                add(chk("link", "fail", "YT_NOT_FOUND", "oEmbed %d：來源網址的影片不存在" % st))
                if not ch:
                    return
            elif st == 200 or st in (401, 403):
                if not ch:
                    add(chk("link", "pass", "OK", "來源影片存在（沒有頻道 ID，無法判斷是否仍在直播）"))
            else:
                add(chk("link", "unknown", "YT_OEMBED_UNAVAILABLE", "oEmbed 暫時查不到（%s）" % (st or o["error"])))
        if not ch:
            return
        page = self.net.yt_web("https://www.youtube.com/channel/%s/live?hl=en" % ch, timeout=TIMEOUT_CHANNEL,
                               dump="channel-%s.html" % ch)
        if page is None:
            add(chk("link", "unknown", "YT_BLOCKED", "YouTube 網頁請求被擋，無法查頻道目前的直播"))
            return
        if page["status"] == 404:
            add(chk("link", "fail", "YT_CHANNEL_NOT_FOUND", "頻道不存在（404）"))
            return
        if page["status"] != 200:
            add(chk("link", "unknown", "YT_CHANNEL_HTTP", "頻道頁回 %s" % (page["status"] or page["error"])))
            return
        info = parse_channel_live(page["body"].decode("utf-8", "replace"))
        live_id = info["videoId"] if (info["videoId"] and info["isLive"]) else None
        if info["missing"]:
            add(chk("link", "fail", "YT_CHANNEL_NOT_FOUND", "頻道不存在"))
        elif live_id:
            res["resolvedVideoId"] = live_id
            if vid and live_id != vid:
                res["suggestedVideoId"] = live_id
                add(chk("link", "warn", "YT_ROTATED", "來源網址的影片 %s 不是頻道目前的直播 %s"
                        "（頻道可能同時有多個直播，請人工確認是不是同一台）" % (vid, live_id)))
            else:
                add(chk("link", "pass", "OK", "頻道正在直播（%s）" % live_id))
        elif info["videoId"]:
            add(chk("link", "warn", "YT_CHANNEL_UPCOMING", "頻道只有尚未開播的預定直播 %s" % info["videoId"]))
        elif info["toChannel"]:
            add(self.soft(cam, "link", "YT_CHANNEL_NO_LIVE", "頻道目前沒有直播"))
        else:
            add(chk("link", "unknown", "YT_PARSE", "頻道頁找不到 canonical（YouTube 可能改版）"))

    # ---- 靜態圖
    def check_image(self, cam, res):
        add = res["checks"].append
        url, src = cam["imageUrl"], cam.get("sourceUrl")
        refresh = cam.get("refreshSec") or 60
        prev = self.prev.get(cam["id"]) or {}
        busted = add_cache_buster(url, refresh, time.time())
        r = self.net.get(busted, headers={"Referer": self.net.site}, max_bytes=MAX_IMAGE, timeout=TIMEOUT_IMAGE)
        st = r["status"]
        if st in (400, 404) and busted != url:                 # 簽章網址可能拒絕多出來的參數
            plain = self.net.get(url, headers={"Referer": self.net.site}, max_bytes=MAX_IMAGE, timeout=TIMEOUT_IMAGE)
            if plain["status"] == 200 and sniff_image(plain["body"]):
                add(chk("image", "warn", "IMG_CACHEBUST", "加了防快取參數就取不到圖（%d），不加可以；前端不能加 ?t=" % st))
                r, st = plain, 200
        if r["error"] == "tls":
            add(chk("image", "fail", "IMG_TLS", "TLS 錯誤：%s" % r["errorText"]))
            return
        if r["error"] == "tls-local":
            add(chk("image", "unknown", "IMG_TLS_LOCAL", "本機的 TLS 函式庫與對方談不攏協定版本（多半是本機太舊，不代表網站壞了）；請用瀏覽器確認"))
            return
        if r["error"] or (st is not None and st >= 500):
            add(self.soft(cam, "image", "IMG_UNREACHABLE", "圖片暫時取不到（%s）" % (st or r["error"])))
            return
        if st in (404, 410):
            add(chk("image", "fail", "IMG_NOT_FOUND", "圖片回 %d" % st))
            return
        if st in (401, 403):
            again = self.net.get(busted, headers={"Referer": src or url}, max_bytes=MAX_IMAGE, timeout=TIMEOUT_IMAGE)
            if again["status"] == 200 and sniff_image(again["body"]):
                add(chk("image", "fail", "IMG_HOTLINK", "有防盜連（帶來源站 Referer 才取得到）→ 改 link-only"))
            else:
                add(chk("image", "unknown", "IMG_BLOCKED", "圖片回 %d，多半是擋機器人，請人工確認" % st))
            return
        if st != 200:
            add(chk("image", "unknown", "IMG_HTTP", "圖片回 %s" % st))
            return

        body, h = r["body"], r["headers"]
        ctype = (h.get("content-type") or "").lower()
        kind = sniff_image(body)
        if not ctype.startswith("image/") or not kind:
            text = body[:4096].decode("utf-8", "replace")
            if any(p in text for p in BLOCKED_PHRASES):
                add(chk("image", "unknown", "IMG_BLOCKED", "回 200 但內容是拒絕頁，多半是擋機器人"))
            else:
                add(chk("image", "fail", "IMG_NOT_IMAGE", "回 200 但不是圖片（content-type %s）" % (ctype or "無")))
            return
        moved = compare_final_url(url, r["url"].split("?t=")[0].split("&t=")[0])
        if moved and moved[0] == "fail":
            add(chk("image", "fail", "IMG_REDIRECT", moved[2]))
            return
        corp = (h.get("cross-origin-resource-policy") or "").lower()
        if corp in ("same-origin", "same-site"):
            add(chk("image", "fail", "IMG_CORP", "Cross-Origin-Resource-Policy: %s，別的網站無法用 <img> 顯示" % corp))
            return
        if len(body) < MIN_IMAGE_FAIL:
            add(chk("image", "fail", "IMG_TINY", "圖片只有 %d 位元組，多半是佔位圖" % len(body)))
            return

        digest = hashlib.sha256(body).hexdigest()
        res["image"] = {"bytes": len(body), "format": kind, "sha256": digest, "lastModified": h.get("last-modified")}
        notes = []
        if len(body) < MIN_IMAGE_WARN:
            notes.append(("IMG_SMALL", "圖片只有 %d 位元組（夜間全黑或佔位圖？）" % len(body)))
        if moved:
            notes.append(("IMG_REDIRECT", moved[2]))
        lm = parse_http_date(h.get("last-modified")) if h.get("last-modified") else None
        if lm is not None:
            ref = parse_http_date(h.get("date")) if h.get("date") else None
            age = (ref if ref is not None else time.time()) - lm
            if age > 86400:
                add(self.soft_or_fail_frozen(cam, age))
                return
            if age > max(3 * refresh, 1800):
                notes.append(("IMG_STALE", "已 %d 分鐘沒更新（refreshSec=%s）" % (age // 60, refresh)))
        elif prev.get("imageHash") and prev["imageHash"] == digest:
            notes.append(("IMG_SAME_HASH", "內容與上次檢查完全相同（沒有 Last-Modified 可判斷；夜間畫面也可能如此）"))
        if notes:
            if off_season(cam, self.month) and all(c in ("IMG_STALE", "IMG_SAME_HASH") for c, _ in notes):
                add(chk("image", "pass", "OFF_SEASON", "非當季（%s）" % notes[0][1], offSeason=True))
            else:
                add(chk("image", "warn", notes[0][0], "；".join(m for _, m in notes)))
        else:
            add(chk("image", "pass", "OK", "圖片正常（%s，%.0f KB）" % (kind, len(body) / 1024.0)))

    def soft_or_fail_frozen(self, cam, age):
        msg = "圖片已 %.0f 小時沒更新，視為凍結" % (age / 3600.0)
        if off_season(cam, self.month):
            return chk("image", "pass", "OFF_SEASON", "非當季（%s）" % msg, offSeason=True)
        return chk("image", "fail", "IMG_FROZEN", msg)

    # ---- 來源頁／外連頁（同一個網址一次執行只抓一次）
    def check_page(self, url):
        with self.cache_lock:
            lock = self.page_locks.setdefault(url, threading.Lock())
        with lock:
            if url not in self.page_cache:
                self.page_cache[url] = self._check_page(url)
            return self.page_cache[url]

    def _check_page(self, url):
        r = self.net.get(url, max_bytes=MAX_PAGE)
        if r["status"] in (403, 503):                           # 換瀏覽器 UA 再試一次
            r2 = self.net.get(url, max_bytes=MAX_PAGE, headers={"User-Agent": BROWSER_UA, "Accept-Language": "ja,en;q=0.8"})
            if r2["status"] in (403, 503) or r2["error"]:
                return chk("link", "unknown", "LINK_BLOCKED", "回 %d，換瀏覽器 UA 仍被擋；請人工確認" % r["status"])
            r = r2
        st = r["status"]
        if r["error"] == "tls":
            return chk("link", "fail", "LINK_TLS", "TLS 錯誤：%s" % r["errorText"])
        if r["error"] == "tls-local":
            return chk("link", "unknown", "LINK_TLS_LOCAL", "本機的 TLS 函式庫與對方談不攏協定版本（多半是本機太舊，不代表網站壞了）；請用瀏覽器確認")
        if r["error"]:
            return chk("link", "warn", "LINK_UNREACHABLE", "連不上（%s）" % r["error"])
        if st in (404, 410):
            return chk("link", "fail", "LINK_NOT_FOUND", "回 %d" % st)
        if st in (401, 429):
            return chk("link", "unknown", "LINK_BLOCKED", "回 %d，請人工確認" % st)
        if st >= 500:
            return chk("link", "warn", "LINK_SERVER_ERROR", "回 %d" % st)
        if st != 200:
            return chk("link", "warn", "LINK_HTTP", "回 %d" % st)
        frameable = frameable_from(r["headers"])
        text = decode_body(r["body"], r["headers"].get("content-type"))
        if any(p in text for p in BLOCKED_PHRASES):
            return chk("link", "unknown", "LINK_BLOCKED", "回 200 但內容是拒絕頁；多半是擋機器人或限日本境內")
        moved = compare_final_url(url, r["url"])
        if moved and moved[0] == "fail":
            return chk("link", "fail", moved[1], moved[2], frameable=frameable)
        m = re.search(r"<title[^>]*>(.*?)</title>", text, re.I | re.S)
        title = m.group(1) if m else ""
        for p in NOT_FOUND_PHRASES:
            if p in text:
                return chk("link", "fail", "LINK_ERROR_TEXT", "頁面出現「%s」" % p, frameable=frameable)
        for p in ENDED_PHRASES:
            if p in title:
                return chk("link", "fail", "LINK_ERROR_TEXT", "標題出現「%s」" % p, frameable=frameable)
        for p in ENDED_PHRASES:
            if p in text:
                return chk("link", "warn", "LINK_ENDED_TEXT", "內文出現「%s」，請人工確認是不是這台" % p, frameable=frameable)
        if moved:
            return chk("link", moved[0], moved[1], moved[2], frameable=frameable)
        return chk("link", "pass", "OK", "來源頁正常", frameable=frameable)


# --------------------------------------------------------------------------- 主流程

def worst(checks):
    lv = "pass"
    for c in checks:
        if ORDER[c["level"]] > ORDER[lv]:
            lv = c["level"]
    return lv


def headline(checks, level):
    if level == "pass":
        return "OK"
    hits = [c for c in checks if c["level"] == level]
    # 「需更新 ID」最優先，其次是連線檢查的結果，格式提醒排最後
    hits.sort(key=lambda c: (0 if c.get("needsNewId") else 1) + (2 if c["code"] == "STATIC" else 0))
    return "%s：%s" % (hits[0]["code"], hits[0]["msg"]) if hits else "OK"


def load_json(path, default=None):
    try:
        with io.open(path, encoding="utf-8") as f:
            return json.load(f)
    except OSError:
        return default


def write_json(path, data):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with io.open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True) + "\n")


def self_test(net, video_id):
    """確認 Referer 真的有送出：缺 Referer 時，不論影片好壞都會得到 Error 153。"""
    page = net.yt_web("https://www.youtube.com/embed/%s?hl=en" % video_id, dump="selftest.html")
    if page is None:
        return "blocked"
    if page["status"] != 200:
        return "unavailable"
    info = parse_embed(page["body"].decode("utf-8", "replace"))
    if classify_embed(info) == "missing_referrer":
        raise ScriptError("自我測試失敗：嵌入頁回「缺 Referer」（Error 153），Referer 沒有送出")
    return "ok" if info["status"] else "unparsed"


def render_summary(results, summary, now, blocked_run, mode, elapsed, requests):
    jst = (now + datetime.timedelta(hours=9)).strftime("%Y-%m-%d %H:%M")
    L = ["# 北海道 livecam 連結檢查　%s JST" % jst, ""]
    L.append("共 %d 台｜通過 %d｜警告 %d｜失敗 %d｜被擋 %d｜略過 %d　（%s 模式，%d 個請求，%.0f 秒）" % (
        summary["total"], summary["pass"], summary["warn"], summary["fail"], summary["unknown"], summary["skipped"],
        mode, requests, elapsed))
    if blocked_run:
        L += ["", "> **本次檢查被擋**：超過 %d%% 的 YouTube 攝影機查不出來，這些結果沒有寫入 health。"
              "請改在家用網路執行（`--local`）。" % int(BLOCKED_RATIO * 100)]
    for level, title in (("fail", "失敗"), ("warn", "警告"), ("unknown", "被擋（查不出來，不算失效）")):
        rows = [r for r in results if r["level"] == level]
        if not rows:
            continue
        L += ["", "## %s %d" % (title, len(rows)), ""]
        for r in rows:
            first = True
            for c in r["checks"]:
                if c["level"] == level:
                    L.append("- `%s`（%s）%s：%s" % (r["id"], r["type"], c["code"], c["msg"]) if first
                             else "  - %s：%s" % (c["code"], c["msg"]))
                    first = False
            if r.get("suggestedVideoId"):
                L.append("  - 建議的新 videoId：`%s`（請人工確認後再改資料）" % r["suggestedVideoId"])
    if summary["fail"] == 0 and summary["warn"] == 0 and summary["unknown"] == 0:
        L += ["", "全部通過。"]
    return "\n".join(L) + "\n"


def main():
    ap = argparse.ArgumentParser(description="檢查攝影機來源是否還活著")
    ap.add_argument("--data", default=os.path.join(ROOT, "data", "cameras.json"))
    ap.add_argument("--health", default=os.path.join(ROOT, "data", "health.json"))
    ap.add_argument("--site", default=os.environ.get("LIVECAM_SITE") or DEFAULT_SITE, help="本站網址（當作 Referer）")
    ap.add_argument("--only", help="只檢查這些 id（逗號分隔）")
    ap.add_argument("--type", choices=TYPES, help="只檢查這一類")
    ap.add_argument("--offline", action="store_true", help="只做不連網的格式檢查")
    ap.add_argument("--strict", action="store_true", help="警告也以結束碼 1 結束")
    ap.add_argument("--local", action="store_true", help="家用網路：所有失敗都算（蓋過 CI 自動偵測）")
    ap.add_argument("--ci", action="store_true", help="CI 模式：只有硬訊號讓結束碼為 1")
    ap.add_argument("--channels", action="store_true", help="每台有 channelId 的都查頻道頁（較耗流量）")
    ap.add_argument("--report", help="把完整 JSON 報告寫到這個路徑")
    ap.add_argument("--summary", help="把 Markdown 摘要另外寫到這個路徑（附加）")
    ap.add_argument("--no-write", action="store_true", help="不寫 health.json")
    ap.add_argument("--selftest-id", default=SELFTEST_VIDEO_ID)
    ap.add_argument("--dump-dir", help="除錯用：把 YouTube 頁面原文存到這個資料夾")
    opts = ap.parse_args()

    ci_mode = (opts.ci or bool(os.environ.get("GITHUB_ACTIONS") or os.environ.get("CI"))) and not opts.local
    site = opts.site if opts.site.endswith("/") else opts.site + "/"
    now = datetime.datetime.utcnow().replace(microsecond=0)
    now_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    t0 = time.time()

    try:
        with io.open(opts.data, encoding="utf-8") as f:
            cams = json.load(f)
    except (OSError, ValueError) as e:
        print("讀不到資料檔 %s：%s" % (opts.data, e), file=sys.stderr)
        return 2
    if isinstance(cams, dict) and isinstance(cams.get("cameras"), list):
        cams = cams["cameras"]
    if not isinstance(cams, list):
        print("資料檔最外層必須是陣列", file=sys.stderr)
        return 2

    old = load_json(opts.health, {}) if os.path.exists(opts.health) else {}
    prev = {k: v for k, v in old.items() if k != "_meta" and isinstance(v, dict)} if isinstance(old, dict) else {}

    today = (now + datetime.timedelta(hours=9)).date()
    static = static_checks(cams, today)
    only = set(x.strip() for x in opts.only.split(",") if x.strip()) if opts.only else None
    if only:
        unknown_ids = only - {c.get("id") for c in cams if isinstance(c, dict)}
        if unknown_ids:
            print("--only 指定了不存在的 id：%s" % "、".join(sorted(unknown_ids)), file=sys.stderr)
            return 2

    net = Net(site, opts.dump_dir)
    if opts.dump_dir:
        os.makedirs(opts.dump_dir, exist_ok=True)
    checker = Checker(net, prev, now, opts)
    results, todo, skipped = [], [], 0
    for i, cam in enumerate(cams):
        cid = cam.get("id") if isinstance(cam, dict) else None
        label = cid if isinstance(cid, str) and cid else "#%d" % (i + 1)
        if only and cid not in only:
            continue
        if opts.type and isinstance(cam, dict) and cam.get("type") != opts.type:
            continue
        sc = [chk("static", lv, "STATIC", msg) for lv, msg in static[i]]
        res = {"id": label, "type": cam.get("type") if isinstance(cam, dict) else "?", "checks": sc}
        results.append(res)
        if any(c["level"] == "fail" for c in sc):
            continue                                   # 格式不對就不連網
        if isinstance(cam, dict) and cam.get("status") == "retired":
            res["skipped"] = True
            skipped += 1
            continue
        if not opts.offline:
            todo.append((cam, res))

    script_error = None
    if todo:
        if any(c.get("type") == "youtube" and c.get("videoId") for c, _ in todo):
            try:
                st = self_test(net, opts.selftest_id)
                if st == "blocked":
                    print("自我測試：YouTube 網頁請求被擋，本次只做 oEmbed 與縮圖檢查。", file=sys.stderr)
            except ScriptError as e:
                print(str(e), file=sys.stderr)
                return 2

        def run(item):
            cam, res = item
            try:
                out = checker.check_camera(cam)
            except ScriptError as e:
                return e
            res["checks"] += out["checks"]
            for k in ("authorName", "resolvedVideoId", "suggestedVideoId", "image", "frameable", "durationMs"):
                if k in out:
                    res[k] = out[k]
            return None

        with ThreadPoolExecutor(max_workers=GLOBAL_CONCURRENCY) as pool:
            for err in pool.map(run, todo):
                if isinstance(err, ScriptError):
                    script_error = err
    if script_error:
        print(str(script_error), file=sys.stderr)
        return 2

    for r in results:
        r["level"] = worst(r["checks"])
    yt = [r for r in results if r["type"] == "youtube" and not r.get("skipped")]
    blocked_run = (not opts.offline) and len(yt) > 0 and (
        sum(1 for r in yt if r["level"] == "unknown") / float(len(yt)) > BLOCKED_RATIO)

    # ---- health.json
    cameras_out = dict(prev) if only or opts.type else {k: v for k, v in prev.items()
                                                       if k in {c.get("id") for c in cams if isinstance(c, dict)}}
    if not opts.offline:
        for r in results:
            if r.get("skipped"):
                continue
            if blocked_run and r["type"] == "youtube" and r["level"] == "unknown":
                continue                               # 被擋的這次不覆蓋原本的紀錄
            strike = any(c.get("strike") for c in r["checks"])
            h = next_health(prev.get(r["id"]), r["level"], now_iso, strike)
            h["lastResult"] = headline(r["checks"], r["level"])
            for k, v in (("resolvedVideoId", r.get("resolvedVideoId")), ("suggestedVideoId", r.get("suggestedVideoId")),
                         ("authorName", r.get("authorName"))):
                if v:
                    h[k] = v
                elif k != "authorName":
                    h.pop(k, None)
            if any(c.get("needsNewId") for c in r["checks"]):
                h["needsNewId"] = True
            else:
                h.pop("needsNewId", None)
            if any(c.get("offSeason") for c in r["checks"]):
                h["offSeason"] = True
            else:
                h.pop("offSeason", None)
            if "frameable" in r:
                h["frameable"] = r["frameable"]
            if r.get("image"):
                h["imageHash"] = r["image"]["sha256"]
                if r["image"].get("lastModified"):
                    h["imageLastModified"] = r["image"]["lastModified"]
                else:
                    h.pop("imageLastModified", None)
            cameras_out[r["id"]] = h

    summary = {"total": len(results), "skipped": skipped}
    for lv in ("pass", "warn", "fail", "unknown"):
        summary[lv] = sum(1 for r in results if r["level"] == lv and not r.get("skipped"))
    mode = "離線" if opts.offline else ("CI" if ci_mode else "本機")
    text = render_summary(results, summary, now, blocked_run, mode, time.time() - t0, net.requests)
    sys.stdout.write(text)
    if opts.summary:
        with io.open(opts.summary, "a", encoding="utf-8") as f:
            f.write(text)
    doc = {"generatedAt": now_iso, "site": site, "runFrom": "ci" if ci_mode else "local", "blocked": blocked_run,
           "summary": summary}
    if opts.report:
        rep = dict(doc)
        rep["results"] = results
        write_json(opts.report, rep)
    if not opts.offline and not opts.no_write:
        out = dict(cameras_out)                        # 最外層是 id → 紀錄（網站直接讀），執行資訊放 _meta
        out["_meta"] = doc
        write_json(opts.health, out)

    fails = [c for r in results for c in r["checks"] if c["level"] == "fail"]
    if ci_mode:
        fails = [c for c in fails if c["code"] in HARD_CODES]
    if fails:
        return 1
    if opts.strict and any(r["level"] == "warn" for r in results):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
