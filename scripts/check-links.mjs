#!/usr/bin/env node
// 檢查 data/cameras.json 每台攝影機的來源是否還活著。
// Node 18+，只用內建模組與內建 fetch，沒有相依套件。
// 規則出處：.claude/skills/livecam-data-audit 第 9 節；實測依據：research/data-audit.md。
// scripts/check-links.py 是功能等價的 Python 版，判斷條件逐條對應——改其中一支時另一支也要改。
//
//   node scripts/check-links.mjs                    全部檢查，結果寫 data/health.json
//   node scripts/check-links.mjs --only id1,id2     只查指定的攝影機
//   node scripts/check-links.mjs --offline          只做不連網的格式檢查
//   node scripts/check-links.mjs --strict           有警告也以結束碼 1 結束
//   node scripts/check-links.mjs --ci               CI 模式：只有硬訊號才讓結束碼為 1（GitHub Actions 會自動啟用）
//   node scripts/check-links.mjs --local            家用網路：所有失敗都算（蓋過 CI 環境的自動偵測）
//
// 結果四種：通過 pass／警告 warn／失敗 fail／被擋 unknown。「被擋」（機器人牆、429、WAF）不是失效，不累加失敗次數。
// 結束碼：0 沒有失敗；1 有失敗（--strict 時含警告）；2 腳本自身問題（資料檔壞掉、嵌入頁自我測試拿到「缺 Referer」）。
// 絕不請求 /watch、/results、/youtubei/、/feeds/。

import { readFile, writeFile, mkdir, appendFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// 部署後請改成正式網址（也可用 --site 或環境變數 LIVECAM_SITE 指定）。它會當成 Referer 送給 YouTube 與圖片主機。
const DEFAULT_SITE = 'https://zhonglunhuang.github.io/hokkaido-livecam/';
const SITE_NAME = 'hokkaido-livecam';
const SELFTEST_VIDEO_ID = 'wRYonRnKsKw'; // research/data-audit.md 的實測樣本；只用來確認 Referer 有送出，影片下線也不影響
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const TIMEOUT = 15000;
const TIMEOUT_IMAGE = 20000;
const TIMEOUT_CHANNEL = 30000; // 頻道頁約 1.4 MB
const RETRY_DELAYS = [2000, 6000];
const GLOBAL_CONCURRENCY = 4;
const GAP_DEFAULT = 1500;
const GAP_YT_WEB = 3000;
const MAX_PAGE = 64 * 1024;
const MAX_IMAGE = 5 * 1024 * 1024;
const MAX_YT_PAGE = 3 * 1024 * 1024;
const MIN_IMAGE_WARN = 2048;
const MIN_IMAGE_FAIL = 1024;
const STRIKE_LIMIT = 3;
const STRIKE_DAYS = 14;
const DEAD_FAILS = 3;
const DEAD_DAYS = 14;
const RECOUNT_HOURS = 6;
const BLOCKED_RATIO = 0.3;
const STALE_VERIFIED_DAYS = 180;

const LAT_MIN = 41.3, LAT_MAX = 45.6, LNG_MIN = 139.3, LNG_MAX = 145.9;
const RE_VIDEO = /^[\w-]{11}$/;
const RE_CHANNEL = /^UC[\w-]{22}$/;
const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;
const TYPES = ['youtube', 'image', 'link'];
const STATUSES = ['confirmed', 'unverified', 'seasonal', 'retired'];

const NOT_FOUND_PHRASES = ['見つかりません', 'ページが存在しません'];
const ENDED_PHRASES = ['公開を終了', '配信を終了', 'サービス終了'];
const BLOCKED_PHRASES = ['アクセス拒否', 'Request Rejected', 'Access Denied', 'Just a moment...'];
const RE_BAD_PATH = /(^|\/)(err(or)?[-_]?404|404(\.html?)?|not[-_]?found|error)(\/|\.|$)/i;

// 這些代碼是「硬訊號」：CI 模式下只有它們會讓結束碼為 1
const HARD_CODES = new Set(['STATIC', 'YT_NOT_FOUND', 'YT_EMBED_DISABLED', 'IMG_NOT_FOUND', 'LINK_NOT_FOUND']);
const ORDER = { pass: 0, warn: 1, unknown: 2, fail: 3 };

class ScriptError extends Error {}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isoNow = (d) => d.toISOString().replace(/\.\d+Z$/, 'Z');

// --------------------------------------------------------------------------- 純函式（.py 版逐條對應）

/** 解析 /embed/<id> 頁的 previewPlayabilityStatus。只比對鍵名，不比對會隨語系變的文字。 */
function parseEmbed(html) {
  const info = {
    status: null, live: false, duration: null, endscreen: false,
    playableInEmbed: false, missingReferrer: html.includes('MISSING_REFERRER'), videoId: null,
  };
  let m = html.match(/"VIDEO_ID":"([^"]*)"/);
  if (m) info.videoId = m[1];
  let data = null;
  m = html.match(/"embedded_player_response":"((?:[^"\\]|\\.)*)"/);
  if (m) {
    try {
      data = JSON.parse(JSON.parse('"' + m[1] + '"'));
    } catch {
      data = null;
    }
  }
  if (data && typeof data === 'object') {
    const st = data.previewPlayabilityStatus;
    if (st && typeof st === 'object') {
      const text = JSON.stringify(st);
      info.status = typeof st.status === 'string' ? st.status : null;
      info.live = 'liveStreamability' in st;
      info.endscreen = text.includes('"displayEndscreen":true');
      info.playableInEmbed = st.playableInEmbed === true;
      if (text.includes('"Error 153"')) info.missingReferrer = true;
    }
    if (data.videoFlags && data.videoFlags.playableInEmbed === true) info.playableInEmbed = true;
    const dur = data.embedPreview?.thumbnailPreviewRenderer?.videoDurationSeconds;
    if (dur !== undefined && dur !== null) info.duration = String(dur);
  } else {
    const un = html.replaceAll('\\"', '"'); // 後備：結構變了就退回字串比對
    m = un.match(/"previewPlayabilityStatus":\{"status":"([A-Z_]+)"/);
    if (m) {
      info.status = m[1];
      info.live = un.includes('"liveStreamabilityRenderer"');
      info.endscreen = un.includes('"displayEndscreen":true');
      info.playableInEmbed = un.includes('"playableInEmbed":true');
      const d = un.match(/"videoDurationSeconds":"(\d+)"/);
      info.duration = d ? d[1] : null;
    }
  }
  return info;
}

/** 回傳 live／ended_archive／ended_gone／embed_disabled／scheduled／private／error／missing_referrer／unknown／other。 */
function classifyEmbed(info) {
  if (info.missingReferrer) return 'missing_referrer';
  const st = info.status;
  if (st === null) return 'unknown';
  if (st === 'OK') {
    if (info.endscreen || (info.duration !== null && info.duration !== '0')) return 'ended_archive';
    return info.live ? 'live' : 'ended_archive';
  }
  if (st === 'LIVE_STREAM_OFFLINE') return 'scheduled';
  if (st === 'UNPLAYABLE') return info.playableInEmbed ? 'ended_gone' : 'embed_disabled';
  if (st === 'LOGIN_REQUIRED') return 'private';
  if (st === 'ERROR') return 'error';
  return 'other';
}

/** 解析 /channel/<UC…>/live：canonical 指向哪裡、是否真的在直播。 */
function parseChannelLive(html) {
  // 預定直播的頁面也帶 "isLive":true，但同時有 "isUpcoming":true（2026-12-12 實測）；那不算正在直播
  const out = { videoId: null, isLive: html.includes('"isLive":true') && !html.includes('"isUpcoming":true'), toChannel: false, missing: false, hasCanonical: false };
  const m = html.match(/<link rel="canonical" href="([^"]+)"/);
  if (m) {
    out.hasCanonical = true;
    const v = m[1].match(/[?&]v=([\w-]{11})/);
    if (v) out.videoId = v[1];
    else if (m[1].includes('/channel/') || m[1].includes('/@')) out.toChannel = true;
  } else if (html.includes('alertRenderer')) {
    out.missing = true;
  }
  return out;
}

function hostOf(u) {
  try {
    return new URL(u).host.toLowerCase();
  } catch {
    return '';
  }
}

function isYoutubeBlock(status, finalUrl) {
  return status === 429 || (finalUrl || '').includes('google.com/sorry') || hostOf(finalUrl || '') === 'consent.youtube.com';
}

function sniffImage(body) {
  const b = body;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  if (b.length >= 4 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'gif';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  return null;
}

function normUrl(u) {
  let p;
  try {
    p = new URL(u);
  } catch {
    return ['', String(u), ''];
  }
  let host = p.host.toLowerCase();
  if (host.startsWith('www.')) host = host.slice(4);
  const pathname = p.pathname.replace(/\/(index\.(html?|php))?$/, '');
  return [host, pathname, p.search.replace(/^\?/, '')];
}

const RE_LANG_SEG = /^\/(en|ja|jp|zh|zh-tw|zh-cn|ko)(?=\/|$)/i;
const LANG_PARAMS = ['lang', 'hl', 'locale'];

/** 拿掉語系路徑段（/en/…）與語系參數（?lang=en），用來認出「只是轉到語系版」的轉址。回傳 "path?query" 字串。 */
function stripLang(pathname, query) {
  const p = pathname.replace(RE_LANG_SEG, '');
  const q = query.split('&').filter((kv) => kv && !LANG_PARAMS.includes(kv.split('=')[0].toLowerCase())).join('&');
  return p + '?' + q;
}

/** 回傳 [level, code, msg] 或 null（網址沒變）。 */
function compareFinalUrl(requested, final) {
  const [rh, rp, rq] = normUrl(requested);
  const [fh, fp, fq] = normUrl(final);
  if (rh === fh && rp === fp && rq === fq) return null;
  if (rh === fh && stripLang(rp, rq) === stripLang(fp, fq)) return null; // 只是依我們送的 Accept-Language: en 轉到語系版，不是搬家
  if (RE_BAD_PATH.test(fp) && !RE_BAD_PATH.test(rp)) return ['fail', 'LINK_SOFT404', `被導到錯誤頁 ${final}`];
  if (fp === '' && rp !== '') return ['fail', 'LINK_TO_HOME', `被導到首頁 ${final}`];
  if (rh === fh) return ['warn', 'LINK_REDIRECT', `同站轉址，請更新網址 → ${final}`];
  return ['warn', 'LINK_REDIRECT', `轉到別的網站，請人工確認 → ${final}`];
}

function latin1(body, n) {
  let s = '';
  const end = Math.min(n, body.length);
  for (let i = 0; i < end; i++) s += String.fromCharCode(body[i]);
  return s;
}

function decodeBody(body, contentType) {
  let m = (contentType || '').match(/charset=["']?([\w-]+)/i);
  if (!m) m = latin1(body, 2048).match(/charset=["']?([\w-]+)/i);
  const enc = m ? m[1] : 'utf-8';
  try {
    return new TextDecoder(enc).decode(body);
  } catch {
    return new TextDecoder('utf-8').decode(body); // 這個 Node 沒有該編碼（例如精簡 ICU 沒有 shift_jis）
  }
}

function frameableFrom(headers) {
  const xfo = (headers['x-frame-options'] || '').toLowerCase();
  if (xfo.includes('deny') || xfo.includes('sameorigin')) return false;
  if ((headers['content-security-policy'] || '').toLowerCase().includes('frame-ancestors')) return false;
  return true;
}

function addCacheBuster(url, refreshSec, nowSec) {
  const step = Math.max(60, Math.floor(refreshSec || 60));
  const t = Math.floor(nowSec / step) * step;
  return url + (url.includes('?') ? '&' : '?') + 't=' + t;
}

function offSeason(cam, month) {
  const months = cam.seasonMonths;
  return Array.isArray(months) && months.length > 0 && !months.includes(month);
}

function parseHttpDate(s) {
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t / 1000;
}

function parseYmd(s) {
  if (typeof s !== 'string' || !RE_DATE.test(s)) return null;
  const y = +s.slice(0, 4), mo = +s.slice(5, 7), d = +s.slice(8, 10);
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return t;
}

/** 不連網的檢查。回傳陣列，第 i 項是第 i 台的 [[level, msg], …]。todayMs＝日本時間今天 00:00 的 UTC 毫秒。 */
function staticChecks(cams, todayMs) {
  const out = cams.map(() => []);
  const seen = new Map();
  const coords = new Map();
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  cams.forEach((c, i) => {
    const add = (lv, msg) => out[i].push([lv, msg]);
    if (!c || typeof c !== 'object' || Array.isArray(c)) {
      add('fail', '不是物件');
      return;
    }
    if (typeof c.id !== 'string' || !c.id) add('fail', '缺 id');
    else if (seen.has(c.id)) add('fail', 'id 重複');
    else seen.set(c.id, i);
    const name = c.name;
    if (!(name && typeof name === 'object' && name.zh && name.ja)) add('fail', 'name.zh／name.ja 不可空');
    if (!c.operator) add('fail', '缺 operator');
    if (!STATUSES.includes(c.status)) add('fail', 'status 不在允許值內');
    if (c.embedPolicy !== 'embed' && c.embedPolicy !== 'link-only') add('fail', 'embedPolicy 不在允許值內');
    const typ = c.type;
    if (!TYPES.includes(typ)) add('fail', 'type 不在允許值內');
    const vid = c.videoId, ch = c.channelId;
    if (vid !== undefined && vid !== null && !(typeof vid === 'string' && RE_VIDEO.test(vid))) add('fail', 'videoId 格式不符');
    if (ch !== undefined && ch !== null && !(typeof ch === 'string' && RE_CHANNEL.test(ch))) add('fail', 'channelId 格式不符');
    if (typ === 'youtube' && !vid && !ch) add('fail', 'youtube 類需要 videoId 或 channelId');
    const img = c.imageUrl;
    if (typ === 'image') {
      if (typeof img !== 'string' || !img) add('fail', 'image 類需要 imageUrl');
      if (!isNum(c.refreshSec) || c.refreshSec <= 0) add('fail', 'image 類需要 refreshSec');
    }
    if (typeof img === 'string' && img.startsWith('http://')) add('fail', 'imageUrl 是 http，必須是 https');
    const src = c.sourceUrl;
    if (typeof src !== 'string' || !/^https?:\/\//.test(src)) add('fail', 'sourceUrl 必須是網址');
    else if (src.startsWith('http://')) add('warn', 'sourceUrl 是 http');
    const lat = c.lat, lng = c.lng;
    if (!isNum(lat) || !isNum(lng)) add('fail', 'lat／lng 必須是數字');
    else if (lat > lng) add('fail', 'lat 大於 lng，疑似經緯度對調');
    else if (!(lat >= LAT_MIN && lat <= LAT_MAX && lng >= LNG_MIN && lng <= LNG_MAX)) add('fail', '座標不在北海道範圍框內');
    else {
      const key = lat + ',' + lng;
      if (!coords.has(key)) coords.set(key, []);
      coords.get(key).push(i);
    }
    const d = parseYmd(c.verifiedAt);
    if (d === null) add('fail', 'verifiedAt 不是有效日期');
    else if (d > todayMs) add('fail', 'verifiedAt 在未來');
    else if ((todayMs - d) / 86400000 > STALE_VERIFIED_DAYS) add('warn', `verifiedAt 已超過 ${STALE_VERIFIED_DAYS} 天`);
  });
  for (const idxs of coords.values()) {
    if (idxs.length > 1) for (const i of idxs) out[i].push(['warn', '座標與另一台完全相同']);
  }
  return out;
}

function daysBetween(aIso, bIso) {
  const a = Date.parse(aIso), b = Date.parse(bIso);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return (b - a) / 86400000;
}

/** 連續失敗的次數以「次／天」計：距上次檢查不到 6 小時的重跑不累加（避免手動連跑幾次就判死）。 */
function countsAsNewRun(prev, nowIso) {
  const last = prev ? prev.lastCheckedAt : undefined;
  return last === undefined || last === null || daysBetween(last, nowIso) * 24 >= RECOUNT_HOURS;
}

/** 這次再記一次「軟失敗」的話，是否已達連續 3 次或超過 14 天。 */
function strikeExpired(prev, nowIso) {
  const p = prev || {};
  const count = (Number(p.softCount) || 0) + (countsAsNewRun(prev, nowIso) ? 1 : 0);
  return count >= STRIKE_LIMIT || (p.softSince != null && daysBetween(p.softSince, nowIso) > STRIKE_DAYS);
}

/** 由上一次的紀錄與這次的結果算出新的 health。level＝pass／warn／fail／unknown。 */
function nextHealth(prev, level, nowIso, strike) {
  const h = { ...(prev || {}) };
  const counts = countsAsNewRun(prev, nowIso);
  h.lastCheckedAt = nowIso;
  if (h.failCount === undefined) h.failCount = 0;
  if (level === 'unknown') {
    h.health = 'unknown'; // 不累加失敗次數
    return h;
  }
  if (strike) {
    h.softCount = (Number(h.softCount) || 0) + (counts ? 1 : 0);
    if (h.softSince === undefined) h.softSince = nowIso;
  } else {
    delete h.softCount;
    delete h.softSince;
  }
  if (level === 'fail') {
    h.failCount = Math.max(1, (Number(h.failCount) || 0) + (counts ? 1 : 0));
    if (h.firstFailAt === undefined) h.firstFailAt = nowIso;
    const days = daysBetween(h.firstFailAt, nowIso);
    h.health = h.failCount >= DEAD_FAILS || days > DEAD_DAYS ? 'dead' : 'offline';
  } else {
    h.failCount = 0;
    delete h.firstFailAt;
    h.health = level === 'pass' ? 'ok' : 'degraded';
    if (level === 'pass') h.lastOkAt = nowIso;
  }
  return h;
}

function worst(checks) {
  let lv = 'pass';
  for (const c of checks) if (ORDER[c.level] > ORDER[lv]) lv = c.level;
  return lv;
}

function headline(checks, level) {
  if (level === 'pass') return 'OK';
  const hits = checks.filter((c) => c.level === level);
  // 「需更新 ID」最優先，其次是連線檢查的結果，格式提醒排最後
  const rank = (c) => (c.needsNewId ? 0 : 1) + (c.code === 'STATIC' ? 2 : 0);
  hits.sort((a, b) => rank(a) - rank(b));
  return hits.length ? `${hits[0].code}：${hits[0].msg}` : 'OK';
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v).sort()) o[k] = sortKeys(v[k]);
    return o;
  }
  return v;
}

function chk(name, level, code, msg, extra) {
  return { name, level, code, msg, ...(extra || {}) };
}

// --------------------------------------------------------------------------- 網路層

class Net {
  constructor(site) {
    this.site = site;
    this.ua = `Mozilla/5.0 (compatible; ${SITE_NAME}-linkcheck/1.0; +${site})`;
    this.lanes = new Map();
    this.active = 0;
    this.waiters = [];
    this.ytWebBlocked = false;
    this.requests = 0;
    this.transport = 'fetch'; // 自我測試發現 fetch 沒送出 Referer 時改成 'https'（node:https）
  }

  async acquire() {
    if (this.active < GLOBAL_CONCURRENCY) {
      this.active++;
      return;
    }
    await new Promise((resolve) => this.waiters.push(resolve)); // 名額由 release 直接轉交
  }

  release() {
    const next = this.waiters.shift();
    if (next) next();
    else this.active--;
  }

  /** 同一條車道（預設＝主機）同時只有一個請求，而且兩個請求之間至少隔 gap 毫秒。 */
  inLane(name, gap, fn) {
    let lane = this.lanes.get(name);
    if (!lane) {
      lane = { tail: Promise.resolve(), last: 0 };
      this.lanes.set(name, lane);
    }
    const run = lane.tail.then(async () => {
      const wait = lane.last + gap - Date.now();
      if (wait > 0) await sleep(wait);
      await this.acquire();
      try {
        return await fn();
      } finally {
        this.release();
        lane.last = Date.now();
      }
    });
    lane.tail = run.then(() => undefined, () => undefined);
    return run;
  }

  /** GET 一個網址。回傳 { status, url（最終網址）, headers, body(Uint8Array), error: null|'timeout'|'tls'|'tls-local'|'network', errorText }。 */
  async get(url, opt = {}) {
    const lane = opt.lane || hostOf(url);
    const gap = opt.gap ?? GAP_DEFAULT;
    const maxBytes = opt.maxBytes ?? MAX_PAGE;
    const timeout = opt.timeout ?? TIMEOUT;
    const retry429 = opt.retry429 ?? true;
    const headers = { 'User-Agent': this.ua, 'Accept-Language': 'en', Accept: '*/*', ...(opt.headers || {}) };
    let res = null;
    for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
      res = await this.inLane(lane, gap, () =>
        this.transport === 'https' ? this.onceHttps(url, headers, maxBytes, timeout) : this.onceFetch(url, headers, maxBytes, timeout));
      this.requests++;
      const st = res.status;
      const retry = res.error === 'timeout' || res.error === 'network' || (st !== null && st >= 500) || (st === 429 && retry429);
      if (!retry || attempt >= RETRY_DELAYS.length) break;
      await sleep(RETRY_DELAYS[attempt]);
    }
    return res;
  }

  static classifyError(e) {
    const parts = [];
    for (let x = e, i = 0; x && i < 4; x = x.cause, i++) parts.push(`${x.name || ''} ${x.code || ''} ${x.message || ''}`);
    const text = parts.join(' | ');
    let kind = 'network';
    if (/TimeoutError|AbortError|ETIMEDOUT|UND_ERR_(CONNECT|HEADERS|BODY)_TIMEOUT|timed? ?out/i.test(text)) kind = 'timeout';
    else if (/PROTOCOL_VERSION|UNSUPPORTED_PROTOCOL|NO_PROTOCOLS_AVAILABLE/i.test(text)) kind = 'tls-local'; // 本機 TLS 函式庫太舊
    else if (/CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS|ALTNAME/i.test(text)) kind = 'tls';
    return { kind, text: text.slice(0, 300) };
  }

  async onceFetch(url, headers, maxBytes, timeout) {
    const out = { status: null, url, headers: {}, body: new Uint8Array(0), error: null, errorText: '' };
    try {
      const resp = await fetch(url, { method: 'GET', headers, redirect: 'follow', signal: AbortSignal.timeout(timeout) });
      out.status = resp.status;
      out.url = resp.url || url;
      resp.headers.forEach((v, k) => {
        out.headers[k.toLowerCase()] = v;
      });
      const chunks = [];
      let size = 0;
      if (resp.body) {
        const reader = resp.body.getReader();
        while (size < maxBytes) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          size += value.length;
        }
        if (size >= maxBytes) await reader.cancel().catch(() => {}); // 讀到需要的位元組後取消
      }
      const body = new Uint8Array(Math.min(size, maxBytes));
      let off = 0;
      for (const c of chunks) {
        const part = off + c.length > body.length ? c.subarray(0, body.length - off) : c;
        body.set(part, off);
        off += part.length;
        if (off >= body.length) break;
      }
      out.body = body;
    } catch (e) {
      const { kind, text } = Net.classifyError(e);
      out.error = kind;
      out.errorText = text;
    }
    return out;
  }

  /** 後備傳輸：node:https，自己跟隨轉址。只在 fetch 送不出 Referer 時使用。 */
  onceHttps(url, headers, maxBytes, timeout) {
    const out = { status: null, url, headers: {}, body: new Uint8Array(0), error: null, errorText: '' };
    const started = Date.now();
    const step = (current, hops) =>
      new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (!settled) {
            settled = true;
            resolve(out);
          }
        };
        const fail = (e) => {
          const { kind, text } = Net.classifyError(e);
          out.error = kind;
          out.errorText = text;
          finish();
        };
        let u;
        try {
          u = new URL(current);
        } catch (e) {
          fail(e);
          return;
        }
        if (u.protocol !== 'https:') {
          fail(new Error('只支援 https（後備傳輸）'));
          return;
        }
        const req = https.request(u, { method: 'GET', headers }, (resp) => {
          const st = resp.statusCode || 0;
          if ([301, 302, 303, 307, 308].includes(st) && resp.headers.location && hops < 5) {
            resp.resume();
            let nextUrl;
            try {
              nextUrl = new URL(resp.headers.location, u).href;
            } catch (e) {
              fail(e);
              return;
            }
            step(nextUrl, hops + 1).then(() => finish());
            return;
          }
          out.status = st;
          out.url = current;
          for (const [k, v] of Object.entries(resp.headers)) out.headers[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
          const chunks = [];
          let size = 0;
          const done = () => {
            out.body = new Uint8Array(Buffer.concat(chunks).subarray(0, maxBytes));
            finish();
          };
          resp.on('data', (c) => {
            chunks.push(c);
            size += c.length;
            if (size >= maxBytes) {
              done();
              req.destroy();
            }
          });
          resp.on('end', done);
          resp.on('error', (e) => (size > 0 ? done() : fail(e)));
        });
        req.setTimeout(Math.max(1000, timeout - (Date.now() - started)), () => req.destroy(Object.assign(new Error('timed out'), { name: 'TimeoutError' })));
        req.on('error', (e) => {
          if (!settled) fail(e);
        });
        req.end();
      });
    return step(url, 0);
  }

  // ---- YouTube 專用：兩條車道（oEmbed 1.5 秒、網頁 3 秒）
  ytOembed(vid) {
    const url = 'https://www.youtube.com/oembed?url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + vid) + '&format=json';
    return this.get(url, { lane: 'yt-oembed', gap: GAP_DEFAULT, maxBytes: MAX_PAGE });
  }

  /** YouTube 網頁（嵌入頁、頻道頁）。一旦遇到機器人牆，本次不再送這類請求；被擋時回傳 null。 */
  async ytWeb(url, timeout = TIMEOUT) {
    if (this.ytWebBlocked) return null;
    const res = await this.get(url, {
      lane: 'yt-web', gap: GAP_YT_WEB, headers: { Referer: this.site }, maxBytes: MAX_YT_PAGE, timeout, retry429: false,
    });
    if (isYoutubeBlock(res.status, res.url)) {
      this.ytWebBlocked = true;
      return null;
    }
    return res;
  }
}

const utf8 = (body) => new TextDecoder('utf-8').decode(body);

// --------------------------------------------------------------------------- 各類檢查

class Checker {
  constructor(net, prevHealth, now, opts) {
    this.net = net;
    this.prev = prevHealth;
    this.now = now;
    this.nowIso = isoNow(now);
    this.month = new Date(now.getTime() + 9 * 3600000).getUTCMonth() + 1; // 季節以日本時間為準
    this.opts = opts;
    this.pageCache = new Map(); // url → Promise<check>
  }

  // 軟失敗：前兩次警告、第三次（或 14 天後）起失敗；非當季一律通過
  soft(cam, name, code, msg, extra = {}) {
    if (offSeason(cam, this.month)) return chk(name, 'pass', 'OFF_SEASON', `非當季（${msg}）`, { offSeason: true, ...extra });
    if (strikeExpired(this.prev[cam.id], this.nowIso)) {
      return chk(name, 'fail', code, `${msg}（已連續 ${STRIKE_LIMIT} 次或超過 ${STRIKE_DAYS} 天）`, { strike: true, ...extra });
    }
    return chk(name, 'warn', code, msg, { strike: true, ...extra });
  }

  async checkCamera(cam) {
    const res = { id: cam.id, type: cam.type, checks: [] };
    const t0 = Date.now();
    if (cam.type === 'youtube') await this.checkYoutube(cam, res);
    else if (cam.type === 'image') await this.checkImage(cam, res);
    const src = cam.sourceUrl;
    if (typeof src === 'string') {
      const host = hostOf(src);
      if (host.endsWith('youtube.com') || host === 'youtu.be') {
        // 不抓 YouTube 的 /watch 頁（會被擋）。type=youtube 的已由 oEmbed＋嵌入頁涵蓋；
        // 外連到 YouTube 的（link／image）另外用頻道 /live 頁或 oEmbed 檢查，否則會一項都沒查就算通過。
        if (cam.type !== 'youtube') await this.checkYoutubeLink(cam, src, res);
      } else {
        const c = { ...(await this.checkPage(src)) };
        if (cam.type !== 'link' && c.level === 'fail') {
          c.level = 'warn'; // 來源頁壞了但畫面本身正常 → 只算警告
          c.msg = '來源頁：' + c.msg;
        } else if (cam.type !== 'link' && c.level === 'unknown') {
          c.level = 'pass'; // 來源頁查不出來，但畫面本身已另外檢查 → 不讓整台變成「被擋」
          c.code = 'SOURCE_UNCHECKED';
          c.msg = `來源頁查不出來（${c.msg}）；畫面本身已另外檢查`;
        }
        c.name = 'source';
        if ('frameable' in c) res.frameable = c.frameable;
        res.checks.push(c);
      }
    }
    res.durationMs = Date.now() - t0;
    return res;
  }

  // ---- YouTube
  async checkYoutube(cam, res) {
    const vid = cam.videoId, ch = cam.channelId;
    const linkOnly = cam.embedPolicy === 'link-only';
    const rotates = Array.isArray(cam.tags) && cam.tags.includes('id-rotates');
    const prev = this.prev[cam.id] || {};
    const add = (c) => res.checks.push(c);
    let videoState = null;

    if (vid) {
      const o = await this.net.ytOembed(vid);
      const st = o.status;
      let stop = false;
      if (st === 200) {
        let meta = {};
        try {
          meta = JSON.parse(utf8(o.body)) || {};
        } catch {
          meta = {};
        }
        if (meta.title) {
          const author = meta.author_name;
          res.authorName = author;
          const expect = cam.channelName || prev.authorName;
          if (author && expect && author !== expect) add(chk('oembed', 'warn', 'YT_AUTHOR_CHANGED', `頻道名稱與紀錄不符：${expect} → ${author}`));
          else add(chk('oembed', 'pass', 'OK', '影片存在且可嵌入'));
        } else if (offSeason(cam, this.month)) {
          add(chk('oembed', 'pass', 'OFF_SEASON', '非當季（oEmbed 沒有標題）', { offSeason: true }));
        } else {
          add(chk('oembed', 'warn', 'YT_NO_TITLE', 'oEmbed 沒有標題（多半已結束或尚未開始）'));
        }
      } else if (st === 401 || st === 403) {
        if (linkOnly) add(chk('oembed', 'pass', 'OK', '擁有者不開放嵌入（本筆已是 link-only）'));
        else add(chk('oembed', 'fail', 'YT_EMBED_DISABLED', `oEmbed ${st}：不能嵌入或不公開 → 改 link-only`));
        stop = true;
      } else if (st === 404 || st === 400) {
        add(chk('oembed', 'fail', 'YT_NOT_FOUND', `oEmbed ${st}：影片不存在`));
        stop = true;
      } else {
        add(chk('oembed', 'unknown', 'YT_OEMBED_UNAVAILABLE', `oEmbed 暫時查不到（${st || o.error}）`));
      }

      if (!stop) {
        videoState = await this.checkEmbedPage(cam, vid, res, rotates);
        const t = await this.net.get(`https://i.ytimg.com/vi/${vid}/hqdefault_live.jpg`, { maxBytes: 2048 });
        if (t.status === 404) add(chk('thumbnail', 'warn', 'YT_THUMB_404', '縮圖 hqdefault_live.jpg 回 404'));
      }
    }

    // 頻道：沒有 videoId、宣告為單一直播、影片不在直播中，或加了 --channels 時才查（頻道頁每次約 1.4 MB）
    const needChannel = Boolean(ch) && (!vid || cam.channelSingleStream === true
      || ['ended_archive', 'ended_gone', 'scheduled', 'error', 'private'].includes(videoState) || this.opts.channels);
    if (needChannel) await this.checkChannel(cam, ch, vid, videoState, res);
  }

  async checkEmbedPage(cam, vid, res, rotates) {
    const add = (c) => res.checks.push(c);
    const page = await this.net.ytWeb(`https://www.youtube.com/embed/${vid}?hl=en`);
    if (page === null) {
      add(chk('embed', 'unknown', 'YT_BLOCKED', 'YouTube 網頁請求被擋，本次無法判斷是否直播中'));
      return null;
    }
    if (page.status !== 200) {
      add(chk('embed', 'unknown', 'YT_EMBED_HTTP', `嵌入頁回 ${page.status || page.error}`));
      return null;
    }
    const info = parseEmbed(utf8(page.body));
    const state = classifyEmbed(info);
    const streams = cam.channelId ? `https://www.youtube.com/channel/${cam.channelId}/streams` : null;
    const off = offSeason(cam, this.month);
    if (state === 'missing_referrer') throw new ScriptError('嵌入頁回「缺 Referer」（Error 153）：Referer 沒有送出，這是腳本的問題');
    if (state === 'live') {
      add(chk('embed', 'pass', 'OK', '直播中'));
    } else if (state === 'ended_archive' || state === 'ended_gone') {
      const what = state === 'ended_archive' ? '直播已結束（變成錄影）' : '直播已結束且沒有存檔';
      if (rotates && streams) add(this.soft(cam, 'embed', 'YT_ID_ROTATED', `需更新 ID：${what}。到 ${streams} 找新的影片 ID`, { needsNewId: true }));
      else if (state === 'ended_archive') add(this.soft(cam, 'embed', 'YT_ENDED', what));
      else if (off) add(chk('embed', 'pass', 'OFF_SEASON', `非當季（${what}）`, { offSeason: true }));
      else add(chk('embed', 'fail', 'YT_UNPLAYABLE', what));
    } else if (state === 'scheduled') {
      if (off) add(chk('embed', 'pass', 'OFF_SEASON', '非當季（尚未開播）', { offSeason: true }));
      else add(chk('embed', 'warn', 'YT_SCHEDULED', '已排程、尚未開播（LIVE_STREAM_OFFLINE）'));
    } else if (state === 'embed_disabled') {
      if (cam.embedPolicy === 'link-only') add(chk('embed', 'pass', 'OK', '擁有者關閉嵌入（本筆已是 link-only）'));
      else add(chk('embed', 'fail', 'YT_UNPLAYABLE', '嵌入頁 UNPLAYABLE：擁有者關閉嵌入 → 改 link-only'));
    } else if (state === 'private') {
      add(chk('embed', 'fail', 'YT_PRIVATE', '私人影片（LOGIN_REQUIRED）'));
    } else if (state === 'error') {
      add(chk('embed', 'fail', 'YT_ERROR', '嵌入頁 ERROR：影片無法播放'));
    } else if (state === 'unknown') {
      add(chk('embed', 'unknown', 'YT_PARSE', '嵌入頁找不到狀態標記（YouTube 可能改版）'));
    } else {
      add(chk('embed', 'warn', 'YT_STATUS_OTHER', `未預期的狀態 ${info.status}`));
    }
    return state;
  }

  async checkChannel(cam, ch, vid, videoState, res) {
    const add = (c) => res.checks.push(c);
    let page = await this.net.ytWeb(`https://www.youtube.com/channel/${ch}/live?hl=en`, TIMEOUT_CHANNEL);
    if (page === null) {
      add(chk('channel', 'unknown', 'YT_BLOCKED', 'YouTube 網頁請求被擋，無法查頻道目前的直播'));
      return;
    }
    if (page.status === 404) {
      add(chk('channel', 'fail', 'YT_CHANNEL_NOT_FOUND', '頻道不存在（404）'));
      return;
    }
    if (page.status !== 200) {
      add(chk('channel', 'unknown', 'YT_CHANNEL_HTTP', `頻道頁回 ${page.status || page.error}`));
      return;
    }
    const info = parseChannelLive(utf8(page.body));
    const liveId = info.videoId && info.isLive ? info.videoId : null;
    if (info.missing) {
      add(chk('channel', 'fail', 'YT_CHANNEL_NOT_FOUND', '頻道不存在'));
    } else if (liveId) {
      res.resolvedVideoId = liveId;
      if (vid && liveId !== vid && ['ended_archive', 'ended_gone', 'error', 'private'].includes(videoState)) {
        const single = cam.channelSingleStream === true;
        res.suggestedVideoId = liveId;
        add(chk('channel', 'warn', 'YT_ROTATED', `videoId 已輪替：${vid} → ${liveId}${single ? '' : '（頻道可能同時有多個直播，請人工確認是不是同一台）'}`));
      } else {
        add(chk('channel', 'pass', 'OK', `頻道目前的直播是 ${liveId}`));
      }
    } else if (info.videoId) {
      add(chk('channel', 'warn', 'YT_CHANNEL_UPCOMING', `頻道只有尚未開播的預定直播 ${info.videoId}`));
    } else if (info.toChannel) {
      if (vid && videoState === 'live') add(chk('channel', 'warn', 'YT_CHANNEL_NO_LIVE', '頻道頁沒有指到直播（但 videoId 正在直播）'));
      else add(this.soft(cam, 'channel', 'YT_CHANNEL_NO_LIVE', '頻道目前沒有直播'));
    } else {
      add(chk('channel', 'unknown', 'YT_PARSE', '頻道頁找不到 canonical（YouTube 可能改版）'));
    }

    if (cam.channelSingleStream === true) {
      page = await this.net.ytWeb(`https://www.youtube.com/embed/live_stream?channel=${ch}&hl=en`);
      if (page === null || page.status !== 200) {
        add(chk('channel-embed', 'unknown', 'YT_BLOCKED', '無法檢查頻道模式嵌入'));
        return;
      }
      const e = parseEmbed(utf8(page.body));
      if (classifyEmbed(e) === 'missing_referrer') throw new ScriptError('頻道嵌入頁回「缺 Referer」（Error 153）');
      if (e.status === 'OK' && e.videoId && e.videoId !== 'live_stream') {
        add(chk('channel-embed', 'pass', 'OK', `頻道模式可播放（${e.videoId}）`));
        // 網站對這台用頻道模式播放，寫死的 videoId 過期不影響觀看：不讓它把整台降成警告
        // （這類頻道每 12–24 小時換一次 ID，否則每天都會被誤標）。建議的新 ID 仍留在報告裡。
        for (const c of res.checks) {
          if (c.level === 'warn' && ['YT_ENDED', 'YT_ID_ROTATED', 'YT_ROTATED', 'YT_NO_TITLE'].includes(c.code)) {
            c.level = 'pass';
            c.msg += '（頻道模式可播放，不影響觀看）';
            delete c.strike;
            delete c.needsNewId;
          }
        }
      } else if (liveId) {
        add(chk('channel-embed', 'fail', 'YT_CHANNEL_MODE_BROKEN', '頻道有直播但頻道模式嵌入無法播放（同時有多個直播，或 YouTube 不支援）→ 改存 videoId'));
      } else {
        add(chk('channel-embed', 'warn', 'YT_CHANNEL_MODE_IDLE', '頻道模式嵌入目前無法播放（頻道沒有直播）'));
      }
    }
  }

  // ---- 外連到 YouTube 的來源（type 不是 youtube；多半是擁有者關閉嵌入的直播）
  async checkYoutubeLink(cam, src, res) {
    const add = (c) => res.checks.push(c);
    let parts = null;
    try {
      parts = new URL(src);
    } catch {
      parts = null;
    }
    const m = parts ? /^\/channel\/(UC[\w-]{22})(?:\/live)?\/?$/.exec(parts.pathname) : null;
    let ch = m ? m[1] : cam.channelId;
    if (!(typeof ch === 'string' && RE_CHANNEL.test(ch))) ch = null;
    let vid = null;
    if (parts) vid = parts.hostname.toLowerCase() === 'youtu.be' ? parts.pathname.replace(/^\/+|\/+$/g, '') : parts.searchParams.get('v');
    if (!(typeof vid === 'string' && RE_VIDEO.test(vid))) vid = null;
    if (!ch && !vid) {
      add(chk('link', 'unknown', 'LINK_YT_UNCHECKED', '來源是 YouTube 網址，但不是 /channel/UC…/live 或 watch?v=，無法自動檢查'));
      return;
    }
    if (vid) {
      const o = await this.net.ytOembed(vid);
      const st = o.status;
      if (st === 404 || st === 400) {
        add(chk('link', 'fail', 'YT_NOT_FOUND', `oEmbed ${st}：來源網址的影片不存在`));
        if (!ch) return;
      } else if (st === 200 || st === 401 || st === 403) {
        if (!ch) add(chk('link', 'pass', 'OK', '來源影片存在（沒有頻道 ID，無法判斷是否仍在直播）'));
      } else {
        add(chk('link', 'unknown', 'YT_OEMBED_UNAVAILABLE', `oEmbed 暫時查不到（${st || o.error}）`));
      }
    }
    if (!ch) return;
    const page = await this.net.ytWeb(`https://www.youtube.com/channel/${ch}/live?hl=en`, TIMEOUT_CHANNEL);
    if (page === null) {
      add(chk('link', 'unknown', 'YT_BLOCKED', 'YouTube 網頁請求被擋，無法查頻道目前的直播'));
      return;
    }
    if (page.status === 404) {
      add(chk('link', 'fail', 'YT_CHANNEL_NOT_FOUND', '頻道不存在（404）'));
      return;
    }
    if (page.status !== 200) {
      add(chk('link', 'unknown', 'YT_CHANNEL_HTTP', `頻道頁回 ${page.status || page.error}`));
      return;
    }
    const info = parseChannelLive(utf8(page.body));
    const liveId = info.videoId && info.isLive ? info.videoId : null;
    if (info.missing) {
      add(chk('link', 'fail', 'YT_CHANNEL_NOT_FOUND', '頻道不存在'));
    } else if (liveId) {
      res.resolvedVideoId = liveId;
      if (vid && liveId !== vid) {
        res.suggestedVideoId = liveId;
        add(chk('link', 'warn', 'YT_ROTATED', `來源網址的影片 ${vid} 不是頻道目前的直播 ${liveId}（頻道可能同時有多個直播，請人工確認是不是同一台）`));
      } else {
        add(chk('link', 'pass', 'OK', `頻道正在直播（${liveId}）`));
      }
    } else if (info.videoId) {
      add(chk('link', 'warn', 'YT_CHANNEL_UPCOMING', `頻道只有尚未開播的預定直播 ${info.videoId}`));
    } else if (info.toChannel) {
      add(this.soft(cam, 'link', 'YT_CHANNEL_NO_LIVE', '頻道目前沒有直播'));
    } else {
      add(chk('link', 'unknown', 'YT_PARSE', '頻道頁找不到 canonical（YouTube 可能改版）'));
    }
  }

  // ---- 靜態圖
  async checkImage(cam, res) {
    const add = (c) => res.checks.push(c);
    const url = cam.imageUrl, src = cam.sourceUrl;
    const refresh = cam.refreshSec || 60;
    const prev = this.prev[cam.id] || {};
    const off = offSeason(cam, this.month);
    const busted = addCacheBuster(url, refresh, Date.now() / 1000);
    const imgOpt = (referer) => ({ headers: { Referer: referer }, maxBytes: MAX_IMAGE, timeout: TIMEOUT_IMAGE });
    let r = await this.net.get(busted, imgOpt(this.net.site));
    let st = r.status;
    if ((st === 400 || st === 404) && busted !== url) { // 簽章網址可能拒絕多出來的參數
      const plain = await this.net.get(url, imgOpt(this.net.site));
      if (plain.status === 200 && sniffImage(plain.body)) {
        add(chk('image', 'warn', 'IMG_CACHEBUST', `加了防快取參數就取不到圖（${st}），不加可以；前端不能加 ?t=`));
        r = plain;
        st = 200;
      }
    }
    if (r.error === 'tls') {
      add(chk('image', 'fail', 'IMG_TLS', `TLS 錯誤：${r.errorText}`));
      return;
    }
    if (r.error === 'tls-local') {
      add(chk('image', 'unknown', 'IMG_TLS_LOCAL', '本機的 TLS 函式庫與對方談不攏協定版本（多半是本機太舊，不代表網站壞了）；請用瀏覽器確認'));
      return;
    }
    if (r.error || (st !== null && st >= 500)) {
      add(this.soft(cam, 'image', 'IMG_UNREACHABLE', `圖片暫時取不到（${st || r.error}）`));
      return;
    }
    if (st === 404 || st === 410) {
      add(chk('image', 'fail', 'IMG_NOT_FOUND', `圖片回 ${st}`));
      return;
    }
    if (st === 401 || st === 403) {
      const again = await this.net.get(busted, imgOpt(src || url));
      if (again.status === 200 && sniffImage(again.body)) add(chk('image', 'fail', 'IMG_HOTLINK', '有防盜連（帶來源站 Referer 才取得到）→ 改 link-only'));
      else add(chk('image', 'unknown', 'IMG_BLOCKED', `圖片回 ${st}，多半是擋機器人，請人工確認`));
      return;
    }
    if (st !== 200) {
      add(chk('image', 'unknown', 'IMG_HTTP', `圖片回 ${st}`));
      return;
    }

    const body = r.body, h = r.headers;
    const ctype = (h['content-type'] || '').toLowerCase();
    const kind = sniffImage(body);
    if (!ctype.startsWith('image/') || !kind) {
      const text = utf8(body.subarray(0, 4096));
      if (BLOCKED_PHRASES.some((p) => text.includes(p))) add(chk('image', 'unknown', 'IMG_BLOCKED', '回 200 但內容是拒絕頁，多半是擋機器人'));
      else add(chk('image', 'fail', 'IMG_NOT_IMAGE', `回 200 但不是圖片（content-type ${ctype || '無'}）`));
      return;
    }
    const moved = compareFinalUrl(url, r.url.split('?t=')[0].split('&t=')[0]);
    if (moved && moved[0] === 'fail') {
      add(chk('image', 'fail', 'IMG_REDIRECT', moved[2]));
      return;
    }
    const corp = (h['cross-origin-resource-policy'] || '').toLowerCase();
    if (corp === 'same-origin' || corp === 'same-site') {
      add(chk('image', 'fail', 'IMG_CORP', `Cross-Origin-Resource-Policy: ${corp}，別的網站無法用 <img> 顯示`));
      return;
    }
    if (body.length < MIN_IMAGE_FAIL) {
      add(chk('image', 'fail', 'IMG_TINY', `圖片只有 ${body.length} 位元組，多半是佔位圖`));
      return;
    }

    const digest = createHash('sha256').update(body).digest('hex');
    res.image = { bytes: body.length, format: kind, sha256: digest, lastModified: h['last-modified'] || null };
    const notes = [];
    if (body.length < MIN_IMAGE_WARN) notes.push(['IMG_SMALL', `圖片只有 ${body.length} 位元組（夜間全黑或佔位圖？）`]);
    if (moved) notes.push(['IMG_REDIRECT', moved[2]]);
    const lm = h['last-modified'] ? parseHttpDate(h['last-modified']) : null;
    if (lm !== null) {
      const ref = h.date ? parseHttpDate(h.date) : null;
      const age = (ref !== null ? ref : Date.now() / 1000) - lm;
      if (age > 86400) {
        const msg = `圖片已 ${Math.round(age / 3600)} 小時沒更新，視為凍結`;
        add(off ? chk('image', 'pass', 'OFF_SEASON', `非當季（${msg}）`, { offSeason: true }) : chk('image', 'fail', 'IMG_FROZEN', msg));
        return;
      }
      if (age > Math.max(3 * refresh, 1800)) notes.push(['IMG_STALE', `已 ${Math.floor(age / 60)} 分鐘沒更新（refreshSec=${refresh}）`]);
    } else if (prev.imageHash && prev.imageHash === digest) {
      notes.push(['IMG_SAME_HASH', '內容與上次檢查完全相同（沒有 Last-Modified 可判斷；夜間畫面也可能如此）']);
    }
    if (notes.length) {
      if (off && notes.every(([c]) => c === 'IMG_STALE' || c === 'IMG_SAME_HASH')) add(chk('image', 'pass', 'OFF_SEASON', `非當季（${notes[0][1]}）`, { offSeason: true }));
      else add(chk('image', 'warn', notes[0][0], notes.map(([, m]) => m).join('；')));
    } else {
      add(chk('image', 'pass', 'OK', `圖片正常（${kind}，${Math.round(body.length / 1024)} KB）`));
    }
  }

  // ---- 來源頁／外連頁（同一個網址一次執行只抓一次）
  checkPage(url) {
    if (!this.pageCache.has(url)) this.pageCache.set(url, this.checkPageOnce(url));
    return this.pageCache.get(url);
  }

  async checkPageOnce(url) {
    let r = await this.net.get(url, { maxBytes: MAX_PAGE });
    if (r.status === 403 || r.status === 503) { // 換瀏覽器 UA 再試一次
      const r2 = await this.net.get(url, { maxBytes: MAX_PAGE, headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'ja,en;q=0.8' } });
      if (r2.status === 403 || r2.status === 503 || r2.error) return chk('link', 'unknown', 'LINK_BLOCKED', `回 ${r.status}，換瀏覽器 UA 仍被擋；請人工確認`);
      r = r2;
    }
    const st = r.status;
    if (r.error === 'tls') return chk('link', 'fail', 'LINK_TLS', `TLS 錯誤：${r.errorText}`);
    if (r.error === 'tls-local') return chk('link', 'unknown', 'LINK_TLS_LOCAL', '本機的 TLS 函式庫與對方談不攏協定版本（多半是本機太舊，不代表網站壞了）；請用瀏覽器確認');
    if (r.error) return chk('link', 'warn', 'LINK_UNREACHABLE', `連不上（${r.error}）`);
    if (st === 404 || st === 410) return chk('link', 'fail', 'LINK_NOT_FOUND', `回 ${st}`);
    if (st === 401 || st === 429) return chk('link', 'unknown', 'LINK_BLOCKED', `回 ${st}，請人工確認`);
    if (st >= 500) return chk('link', 'warn', 'LINK_SERVER_ERROR', `回 ${st}`);
    if (st !== 200) return chk('link', 'warn', 'LINK_HTTP', `回 ${st}`);
    const frameable = frameableFrom(r.headers);
    const text = decodeBody(r.body, r.headers['content-type']);
    if (BLOCKED_PHRASES.some((p) => text.includes(p))) return chk('link', 'unknown', 'LINK_BLOCKED', '回 200 但內容是拒絕頁；多半是擋機器人或限日本境內');
    const moved = compareFinalUrl(url, r.url);
    if (moved && moved[0] === 'fail') return chk('link', 'fail', moved[1], moved[2], { frameable });
    const m = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = m ? m[1] : '';
    for (const p of NOT_FOUND_PHRASES) if (text.includes(p)) return chk('link', 'fail', 'LINK_ERROR_TEXT', `頁面出現「${p}」`, { frameable });
    for (const p of ENDED_PHRASES) if (title.includes(p)) return chk('link', 'fail', 'LINK_ERROR_TEXT', `標題出現「${p}」`, { frameable });
    for (const p of ENDED_PHRASES) if (text.includes(p)) return chk('link', 'warn', 'LINK_ENDED_TEXT', `內文出現「${p}」，請人工確認是不是這台`, { frameable });
    if (moved) return chk('link', moved[0], moved[1], moved[2], { frameable });
    return chk('link', 'pass', 'OK', '來源頁正常', { frameable });
  }
}

// --------------------------------------------------------------------------- 主流程

/** 確認 Referer 真的有送出：缺 Referer 時，不論影片好壞都會得到 Error 153。 */
async function selfTest(net, videoId) {
  const probe = async () => {
    const page = await net.ytWeb(`https://www.youtube.com/embed/${videoId}?hl=en`);
    if (page === null) return 'blocked';
    if (page.status !== 200) return 'unavailable';
    const info = parseEmbed(utf8(page.body));
    if (classifyEmbed(info) === 'missing_referrer') return 'missing_referrer';
    return info.status ? 'ok' : 'unparsed';
  };
  let st = await probe();
  if (st === 'missing_referrer' && net.transport === 'fetch') {
    console.error('自我測試：內建 fetch 沒有送出 Referer，改用 node:https 傳輸再試。');
    net.transport = 'https';
    st = await probe();
  }
  if (st === 'missing_referrer') throw new ScriptError('自我測試失敗：嵌入頁回「缺 Referer」（Error 153），Referer 沒有送出');
  return st;
}

function renderSummary(results, summary, now, blockedRun, mode, elapsedSec, requests) {
  const j = new Date(now.getTime() + 9 * 3600000).toISOString();
  const L = [`# 北海道 livecam 連結檢查　${j.slice(0, 10)} ${j.slice(11, 16)} JST`, ''];
  L.push(`共 ${summary.total} 台｜通過 ${summary.pass}｜警告 ${summary.warn}｜失敗 ${summary.fail}｜被擋 ${summary.unknown}｜略過 ${summary.skipped}　（${mode} 模式，${requests} 個請求，${Math.round(elapsedSec)} 秒）`);
  if (blockedRun) {
    L.push('', `> **本次檢查被擋**：超過 ${Math.round(BLOCKED_RATIO * 100)}% 的 YouTube 攝影機查不出來，這些結果沒有寫入 health。請改在家用網路執行（\`--local\`）。`);
  }
  for (const [level, title] of [['fail', '失敗'], ['warn', '警告'], ['unknown', '被擋（查不出來，不算失效）']]) {
    const rows = results.filter((r) => r.level === level);
    if (!rows.length) continue;
    L.push('', `## ${title} ${rows.length}`, '');
    for (const r of rows) {
      let first = true;
      for (const c of r.checks) {
        if (c.level !== level) continue;
        L.push(first ? `- \`${r.id}\`（${r.type}）${c.code}：${c.msg}` : `  - ${c.code}：${c.msg}`);
        first = false;
      }
      if (r.suggestedVideoId) L.push(`  - 建議的新 videoId：\`${r.suggestedVideoId}\`（請人工確認後再改資料）`);
    }
  }
  if (summary.fail === 0 && summary.warn === 0 && summary.unknown === 0) L.push('', '全部通過。');
  return L.join('\n') + '\n';
}

function parseArgs(argv) {
  const opts = {
    data: path.join(ROOT, 'data', 'cameras.json'), health: path.join(ROOT, 'data', 'health.json'),
    site: process.env.LIVECAM_SITE || DEFAULT_SITE, only: null, type: null, offline: false, strict: false,
    local: false, ci: false, channels: false, report: null, summary: null, noWrite: false, selftestId: SELFTEST_VIDEO_ID,
  };
  const flags = { '--offline': 'offline', '--strict': 'strict', '--local': 'local', '--ci': 'ci', '--channels': 'channels', '--no-write': 'noWrite' };
  const values = { '--data': 'data', '--health': 'health', '--site': 'site', '--only': 'only', '--type': 'type', '--report': 'report', '--summary': 'summary', '--selftest-id': 'selftestId' };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    let inline = null;
    const eq = a.indexOf('=');
    if (a.startsWith('--') && eq > 0) {
      inline = a.slice(eq + 1);
      a = a.slice(0, eq);
    }
    if (a === '-h' || a === '--help') {
      console.log('用法：node scripts/check-links.mjs [--only id,…] [--type youtube|image|link] [--offline] [--strict] [--ci|--local]\n'
        + '      [--channels] [--site 網址] [--data 路徑] [--health 路徑] [--report 路徑] [--summary 路徑] [--no-write]');
      process.exit(0);
    } else if (a in flags) {
      opts[flags[a]] = true;
    } else if (a in values) {
      const v = inline !== null ? inline : argv[++i];
      if (v === undefined) throw new ScriptError(`${a} 需要一個值`);
      opts[values[a]] = v;
    } else {
      throw new ScriptError(`不認得的參數：${argv[i]}`);
    }
  }
  if (opts.type && !TYPES.includes(opts.type)) throw new ScriptError('--type 必須是 youtube、image 或 link');
  return opts;
}

async function writeJson(file, data) {
  await mkdir(path.dirname(path.resolve(file)), { recursive: true });
  await writeFile(file, JSON.stringify(sortKeys(data), null, 2) + '\n', 'utf8');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const ciMode = (opts.ci || Boolean(process.env.GITHUB_ACTIONS || process.env.CI)) && !opts.local;
  const site = opts.site.endsWith('/') ? opts.site : opts.site + '/';
  const now = new Date(Math.floor(Date.now() / 1000) * 1000);
  const nowIso = isoNow(now);
  const t0 = Date.now();

  let cams;
  try {
    cams = JSON.parse(await readFile(opts.data, 'utf8'));
  } catch (e) {
    console.error(`讀不到資料檔 ${opts.data}：${e.message}`);
    return 2;
  }
  if (cams && !Array.isArray(cams) && Array.isArray(cams.cameras)) cams = cams.cameras;
  if (!Array.isArray(cams)) {
    console.error('資料檔最外層必須是陣列');
    return 2;
  }

  let prev = {};
  if (existsSync(opts.health)) {
    try {
      const old = JSON.parse(await readFile(opts.health, 'utf8'));
      if (old && typeof old === 'object' && !Array.isArray(old)) {
        for (const [k, v] of Object.entries(old)) if (k !== '_meta' && v && typeof v === 'object') prev[k] = v;
      }
    } catch (e) {
      console.error(`讀不到資料檔 ${opts.health}：${e.message}`);
      return 2;
    }
  }

  const jst = new Date(now.getTime() + 9 * 3600000);
  const todayMs = Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate());
  const stat = staticChecks(cams, todayMs);
  const allIds = new Set(cams.filter((c) => c && typeof c === 'object').map((c) => c.id));
  const only = opts.only ? new Set(opts.only.split(',').map((x) => x.trim()).filter(Boolean)) : null;
  if (only) {
    const missing = [...only].filter((id) => !allIds.has(id)).sort();
    if (missing.length) {
      console.error(`--only 指定了不存在的 id：${missing.join('、')}`);
      return 2;
    }
  }

  const net = new Net(site);
  const checker = new Checker(net, prev, now, opts);
  const results = [];
  const todo = [];
  let skipped = 0;
  cams.forEach((cam, i) => {
    const isObj = cam && typeof cam === 'object' && !Array.isArray(cam);
    const cid = isObj ? cam.id : null;
    const label = typeof cid === 'string' && cid ? cid : `#${i + 1}`;
    if (only && !only.has(cid)) return;
    if (opts.type && isObj && cam.type !== opts.type) return;
    const sc = stat[i].map(([lv, msg]) => chk('static', lv, 'STATIC', msg));
    const res = { id: label, type: isObj ? cam.type : '?', checks: sc };
    results.push(res);
    if (sc.some((c) => c.level === 'fail')) return; // 格式不對就不連網
    if (isObj && cam.status === 'retired') {
      res.skipped = true;
      skipped++;
      return;
    }
    if (!opts.offline) todo.push([cam, res]);
  });

  if (todo.length) {
    if (todo.some(([c]) => c.type === 'youtube' && c.videoId)) {
      const st = await selfTest(net, opts.selftestId);
      if (st === 'blocked') console.error('自我測試：YouTube 網頁請求被擋，本次只做 oEmbed 與縮圖檢查。');
    }
    let next = 0;
    let scriptError = null;
    const worker = async () => {
      while (next < todo.length && !scriptError) {
        const [cam, res] = todo[next++];
        try {
          const out = await checker.checkCamera(cam);
          res.checks.push(...out.checks);
          for (const k of ['authorName', 'resolvedVideoId', 'suggestedVideoId', 'image', 'frameable', 'durationMs']) {
            if (k in out) res[k] = out[k];
          }
        } catch (e) {
          if (e instanceof ScriptError) scriptError = e;
          else res.checks.push(chk('internal', 'unknown', 'INTERNAL', `檢查時發生例外：${e && e.message ? e.message : e}`));
        }
      }
    };
    await Promise.all(Array.from({ length: GLOBAL_CONCURRENCY }, worker));
    if (scriptError) throw scriptError;
  }

  for (const r of results) r.level = worst(r.checks);
  const yt = results.filter((r) => r.type === 'youtube' && !r.skipped);
  const blockedRun = !opts.offline && yt.length > 0 && yt.filter((r) => r.level === 'unknown').length / yt.length > BLOCKED_RATIO;

  // ---- health.json
  const camerasOut = {};
  for (const [k, v] of Object.entries(prev)) if (only || opts.type || allIds.has(k)) camerasOut[k] = v;
  if (!opts.offline) {
    for (const r of results) {
      if (r.skipped) continue;
      if (blockedRun && r.type === 'youtube' && r.level === 'unknown') continue; // 被擋的這次不覆蓋原本的紀錄
      const strike = r.checks.some((c) => c.strike);
      const h = nextHealth(prev[r.id], r.level, nowIso, strike);
      h.lastResult = headline(r.checks, r.level);
      for (const k of ['resolvedVideoId', 'suggestedVideoId', 'authorName']) {
        if (r[k]) h[k] = r[k];
        else if (k !== 'authorName') delete h[k];
      }
      if (r.checks.some((c) => c.needsNewId)) h.needsNewId = true;
      else delete h.needsNewId;
      if (r.checks.some((c) => c.offSeason)) h.offSeason = true;
      else delete h.offSeason;
      if ('frameable' in r) h.frameable = r.frameable;
      if (r.image) {
        h.imageHash = r.image.sha256;
        if (r.image.lastModified) h.imageLastModified = r.image.lastModified;
        else delete h.imageLastModified;
      }
      camerasOut[r.id] = h;
    }
  }

  const summary = { total: results.length, skipped };
  for (const lv of ['pass', 'warn', 'fail', 'unknown']) summary[lv] = results.filter((r) => r.level === lv && !r.skipped).length;
  const mode = opts.offline ? '離線' : ciMode ? 'CI' : '本機';
  const text = renderSummary(results, summary, now, blockedRun, mode, (Date.now() - t0) / 1000, net.requests);
  process.stdout.write(text);
  if (opts.summary) await appendFile(opts.summary, text, 'utf8');
  const doc = { generatedAt: nowIso, site, runFrom: ciMode ? 'ci' : 'local', blocked: blockedRun, summary };
  if (opts.report) await writeJson(opts.report, { ...doc, results });
  // 最外層是 id → 紀錄（網站直接讀），執行資訊放 _meta
  if (!opts.offline && !opts.noWrite) await writeJson(opts.health, { ...camerasOut, _meta: doc });

  let fails = results.flatMap((r) => r.checks).filter((c) => c.level === 'fail');
  if (ciMode) fails = fails.filter((c) => HARD_CODES.has(c.code));
  if (fails.length) return 1;
  if (opts.strict && results.some((r) => r.level === 'warn')) return 1;
  return 0;
}

const isMain = typeof process !== 'undefined' && Boolean(process.argv && process.argv[1])
  && (import.meta.url === pathToFileURL(process.argv[1]).href || path.basename(process.argv[1]) === 'check-links.mjs');
if (isMain) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.error(e instanceof ScriptError ? e.message : e);
      process.exitCode = 2;
    },
  );
}

export {
  parseEmbed, classifyEmbed, parseChannelLive, isYoutubeBlock, sniffImage, normUrl, compareFinalUrl, decodeBody,
  frameableFrom, addCacheBuster, offSeason, staticChecks, nextHealth, strikeExpired, worst, headline, sortKeys,
  renderSummary, parseArgs, Net, Checker,
};
