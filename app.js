/* 北海道雪球追景：原生 JS、無 build。規則見 .claude/skills/livecam-ux、livecam-design、livecam-data-audit。 */
(() => {
'use strict';

/* ================= 小工具 ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const root = document.documentElement;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => (typeof u === 'string' && /^https?:\/\//i.test(u)) ? u : '';
const store = {
  get(k, d = null) { try { const v = localStorage.getItem('hk.' + k); if (v == null) return d; const j = JSON.parse(v); return j == null ? d : j; } catch (e) { return d; } },   // 存到字串 "null" 時也回預設值
  set(k, v) { try { localStorage.setItem('hk.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem('hk.' + k); } catch (e) { /* 忽略 */ } }
};
const mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const mqDark = window.matchMedia('(prefers-color-scheme: dark)');
const mqRail = window.matchMedia('(min-width:1024px),(orientation:landscape) and (max-height:500px)');
const reduced = () => mqReduced.matches;
const VERSION = '1.0.4';
const HOKKAIDO = { s: 41.30, n: 45.60, w: 139.30, e: 145.90 };   // 與 livecam-data-audit 的範圍框一致
const inHokkaido = (lat, lng) => lat >= HOKKAIDO.s && lat <= HOKKAIDO.n && lng >= HOKKAIDO.w && lng <= HOKKAIDO.e;
const TABS = ['nearby', 'map', 'spots', 'favs'];
const TAB_TITLE = { nearby: '我附近', map: '地圖', spots: '景點', favs: '收藏' };
const REGION_ORDER = ['道央', '道南', '道北', '道東', '十勝'];
const SCENES = { '市街': 'city', '公園': 'park', '運河港口': 'canal', '夜景': 'night', '湖': 'lake', '溫泉': 'onsen', '雪場': 'ski', '纜車': 'ropeway', '動物園': 'zoo', '流冰': 'ice', '雪原': 'snowfield' };
const SCENE_HINT = [['運河', 'canal'], ['港', 'canal'], ['夜景', 'night'], ['溫泉', 'onsen'], ['雪場', 'ski'], ['滑雪', 'ski'], ['纜車', 'ropeway'], ['動物', 'zoo'], ['流冰', 'ice'], ['湖', 'lake'], ['公園', 'park'], ['市街', 'city'], ['機場', 'city'], ['車站', 'city']];
const SCENE_NAME = Object.keys(SCENES).reduce((o, k) => { o[SCENES[k]] = k; return o; }, {});
const HIDDEN_TAGS = new Set(['id-rotates']);
/* 專案頁面（下架聯絡用）。repo 建好後把網址填在這裡；留空時頁面上不會出現聯絡連結。 */
const PROJECT_URL = 'https://github.com/zhonglunhuang/hokkaido-livecam/issues';
/* 地區的人工排序：景點頁的分組、「我附近」的地區籤與景點下拉選單共用這一份。
   以「旅客先想到的地方」排（札幌 → 小樽 → 新千歲…），每個大區裡沒列到的地區排在該區最後。
   比對方式：地區名完全相同，否則取名稱裡含有的最長一筆（例：「新千歲・支笏湖」對到「新千歲」）。
   第二欄為 1 的會出現在「我附近」的地區籤。 */
const AREAS = [
  ['札幌', 1], ['札幌近郊'], ['小樽', 1], ['新千歲', 1], ['千歲'], ['支笏'], ['定山溪', 1], ['洞爺', 1], ['登別', 1],
  ['二世古', 1], ['Kiroro'], ['留壽都'], ['手稻'], ['余市'], ['積丹'], ['室蘭'], ['苫小牧'], ['岩見澤'], ['夕張'],
  ['函館', 1], ['大沼'], ['北斗'], ['松前'], ['江差'],
  ['旭川', 1], ['美瑛', 1], ['富良野', 1], ['旭岳'], ['層雲峽'], ['占冠'], ['留萌'], ['稚內'], ['利尻'], ['禮文'],
  ['釧路', 1], ['阿寒', 1], ['摩周'], ['弟子屈'], ['鶴居'], ['知床', 1], ['網走', 1], ['紋別'], ['小清水'], ['佐呂間'], ['北見'],
  ['中標津'], ['別海'], ['根室'], ['厚岸'], ['霧多布'],
  ['帶廣', 1], ['十勝川'], ['十勝']
];
const areaIdxCache = new Map();
function areaIdx(area) {
  if (areaIdxCache.has(area)) return areaIdxCache.get(area);
  let i = AREAS.findIndex(a => a[0] === area);
  if (i < 0) { let len = 0; AREAS.forEach((a, k) => { if (area.includes(a[0]) && a[0].length > len) { len = a[0].length; i = k; } }); }
  areaIdxCache.set(area, i); return i;
}
const regionRank = r => REGION_ORDER.indexOf(r) + 1 || 99;
const areaRank = a => { const i = areaIdx(a || ''); return i < 0 ? 999 : i; };
/* 依（大區、地區人工排序、原本順序）排序；get 取出 {region, area} */
function byArea(list, get) {
  return list.map((x, i) => ({ x, i, g: get(x) })).sort((a, b) => regionRank(a.g.region) - regionRank(b.g.region) || areaRank(a.g.area) - areaRank(b.g.area) || a.i - b.i).map(o => o.x);
}
const isTokyoTz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Tokyo'; } catch (e) { return false; } })();
const UA = navigator.userAgent || '';
const inAppBrowser = /Line\/|FBAN|FBAV|Instagram/i.test(UA);
const isIOS = /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
const isStandalone = () => ['standalone', 'fullscreen', 'minimal-ui'].some(m => window.matchMedia('(display-mode: ' + m + ')').matches) || navigator.standalone === true;
/* 已加入主畫面：目前就是獨立視窗，或這個瀏覽器收到過 appinstalled。iOS 的 Safari 無從得知（主畫面 App 與 Safari 的儲存不共用），在 Safari 裡仍會提醒 */
const isInstalled = () => isStandalone() || !!store.get('installed');

const state = {
  loaded: false, loadError: false, slow: false,
  cams: [], camById: new Map(), spots: [], spotById: new Map(),
  tab: null, openCam: null, openSpot: null,
  favs: new Set(), filter: { q: '', types: new Set(), scenes: new Set(), favOnly: false }, openAreas: new Set(), shutAreas: new Set(),
  center: null /* boot() 一定會填：沒選過就是 DEFAULT_CENTER */, geo: { status: 'idle' }, radius: 20, nearLimit: 25, pickerOpen: false,
  saver: root.classList.contains('saver'), mapOk: false, player: null, dirty: new Set(TABS)
};

/* ================= 時間、距離、日出日落 ================= */
const jstFmt = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false });
const jstHM = d => jstFmt.format(d);
const jstMonth = () => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tokyo', month: 'numeric' }).format(new Date()));
function ago(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  return m < 1 ? '剛剛' : m < 60 ? m + ' 分鐘前' : m < 1440 ? Math.round(m / 60) + ' 小時前' : Math.round(m / 1440) + ' 天前';
}
/* 頁面上的時間一律以日本時間標示（和「關於」的說明一致），不跟手機時區走 */
const jstDayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' });
function dayLabel(ts) {
  const a = jstDayFmt.format(new Date(ts)), b = jstDayFmt.format(new Date()), m = a.split('-').map(Number);
  const days = Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  return (days === 0 ? '今天' : days === 1 ? '昨天' : m[1] + ' 月 ' + m[2] + ' 日') + ' ' + jstHM(new Date(ts)) + '（日本時間）';
}
function haversine(a, b, c, d) {
  const R = 6371, r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r;
  const h = Math.sin(x / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(y / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function fmtDist(km, approx) {
  const s = km < 1 ? Math.max(10, Math.round(km * 100) * 10) + ' 公尺' : km < 10 ? km.toFixed(1) + ' 公里' : Math.round(km) + ' 公里';
  return (approx ? '約 ' : '') + s;
}
/* 日出日落（簡化的太陽位置公式，誤差約數分鐘），回傳 UTC 毫秒 */
function sunTimes(lat, lng, now = Date.now()) {
  const r = Math.PI / 180, J = now / 864e5 + 2440587.5;
  const n = Math.round(J - 2451545.0009 + lng / 360), Js = 2451545.0009 - lng / 360 + n;
  const M = (357.5291 + 0.98560028 * (Js - 2451545)) % 360;
  const C = 1.9148 * Math.sin(M * r) + 0.02 * Math.sin(2 * M * r) + 0.0003 * Math.sin(3 * M * r);
  const lam = (M + C + 180 + 102.9372) % 360;
  const Jt = Js + 0.0053 * Math.sin(M * r) - 0.0069 * Math.sin(2 * lam * r);
  const dec = Math.asin(Math.sin(lam * r) * Math.sin(23.44 * r));
  const cosw = (Math.sin(-0.83 * r) - Math.sin(lat * r) * Math.sin(dec)) / (Math.cos(lat * r) * Math.cos(dec));
  if (cosw < -1 || cosw > 1) return null;
  const w = Math.acos(cosw) / r / 360, toMs = j => (j - 2440587.5) * 864e5;
  return { rise: toMs(Jt - w), set: toMs(Jt + w) };
}

/* ================= 資料 ================= */
/* 能不能在站內直接顯示（播放器或圖片）。這個取捨集中在這一個函式：
   目前只有 embedPolicy 明確為 "embed" 才顯示；其餘（link-only、缺漏）一律只外連。 */
function canShowInline(cam) { return cam.embedPolicy === 'embed'; }
/* 面板的呈現方式：yt＝點擊後嵌入播放器、img＝靜態圖、link＝只給來源連結 */
function modeOf(cam) {
  if (!canShowInline(cam)) return 'link';
  if (cam.type === 'youtube' && (cam.videoId || useChannel(cam))) return 'yt';
  if (cam.type === 'image' && cam.imageUrl) return 'img';
  return 'link';
}
/* 只開一個直播的頻道用頻道模式嵌入（影片 ID 會輪替）；其餘用 videoId */
const useChannel = cam => !!(cam.channelSingleStream && cam.channelId);
function normCam(c) {
  if (!c || typeof c !== 'object' || c.id == null || c.status === 'retired') return null;
  const nm = (c.name && typeof c.name === 'object') ? c.name : {};
  const cam = {
    id: String(c.id), zh: String(nm.zh || c.name_zh || (typeof c.name === 'string' ? c.name : '') || c.id), ja: String(nm.ja || c.name_ja || ''),
    lat: Number(c.lat), lng: Number(c.lng), type: ['youtube', 'image', 'link'].includes(c.type) ? c.type : 'link',
    sourceUrl: safeUrl(c.sourceUrl), viewerUrl: safeUrl(c.viewerUrl), operator: c.operator ? String(c.operator) : '',
    status: c.status || 'unverified', verifiedAt: c.verifiedAt || '', embedPolicy: c.embedPolicy || 'link-only',
    videoId: /^[\w-]{11}$/.test(c.videoId || '') ? c.videoId : '', channelId: /^UC[\w-]{22}$/.test(c.channelId || '') ? c.channelId : '',
    channelSingleStream: c.channelSingleStream === true,
    imageUrl: /^https:\/\//i.test(c.imageUrl || '') ? c.imageUrl : '', refreshSec: Math.max(60, Number(c.refreshSec) || 300),
    region: c.region ? String(c.region) : '其他', area: c.area ? String(c.area) : '', spot: c.spot != null ? String(c.spot) : '',
    seasonMonths: Array.isArray(c.seasonMonths) ? c.seasonMonths.map(Number) : [],
    focus: (c.focus && typeof c.focus === 'object') ? c.focus : null,
    tags: Array.isArray(c.tags) ? c.tags.map(String) : [], aliases: Array.isArray(c.aliases) ? c.aliases.map(String) : [],
    nameShort: c.nameShort ? String(c.nameShort) : '', scene: c.scene ? String(c.scene) : '', visitorNote: c.visitorNote ? String(c.visitorNote) : '',   // notes、permissionNote 是內部備註，不進前端
    viewTarget: c.viewTarget ? String(c.viewTarget) : '', approx: c.locationPrecision === 'approx', noPos: c.locationPrecision === 'unknown', seasonal: c.status === 'seasonal', health: ''
  };
  cam.hasPos = !cam.noPos && Number.isFinite(cam.lat) && Number.isFinite(cam.lng) && inHokkaido(cam.lat, cam.lng);
  cam.mode = modeOf(cam);
  cam.rotates = cam.tags.includes('id-rotates');
  cam.showTags = cam.tags.filter(t => !HIDDEN_TAGS.has(t));
  let sc = SCENES[cam.scene];
  if (!sc) { const hay = cam.tags.join(' ') + ' ' + cam.zh; const hit = SCENE_HINT.find(h => hay.includes(h[0])); sc = hit ? hit[1] : 'snowfield'; }
  cam.sceneSrc = 'img/scene-' + sc + '.svg'; cam.sceneName = SCENE_NAME[sc];   // 篩選用的場景類別，每台都有
  return cam;
}
const outOfSeason = cam => cam.seasonMonths.length > 0 && !cam.seasonMonths.includes(jstMonth());
const fmtMonths = m => m.length > 1 ? m[0] + '–' + m[m.length - 1] + ' 月' : m.join('') + ' 月';
function camState(cam) {
  if (cam.seasonal && outOfSeason(cam)) return 'offseason';
  if (cam.health === 'dead' || cam.health === 'offline') return 'offline';
  if (cam.status === 'unverified' || cam.notLive) return 'unknown';
  return 'live';
}
/* 每日檢查標成 degraded（有警告）的原因很多，多數不影響觀看（轉址、頻道改名…）；只有這幾種代表「現在多半沒有直播」，不能再標成直播中 */
const NOT_LIVE_CODES = new Set(['YT_ENDED', 'YT_ID_ROTATED', 'YT_NO_TITLE', 'YT_SCHEDULED', 'YT_CHANNEL_UPCOMING', 'YT_CHANNEL_MODE_IDLE']);
const stClass = st => st === 'live' ? 'is-live' : st === 'unknown' ? 'is-unknown' : 'is-offline';
function stLabel(cam, st = camState(cam)) {
  return st === 'offline' ? '離線' : st === 'offseason' ? '非當季' : st === 'unknown' ? '未確認' : cam.mode === 'yt' ? '直播中' : cam.mode === 'img' ? '定時照片' : '外部連結';
}
function tagHtml(cam) {
  const st = camState(cam), lb = stLabel(cam, st);
  if (st === 'offline' || st === 'offseason') return `<span class="tag tag-offline"><i></i>${lb}</span>`;
  if (st === 'unknown') return `<span class="tag tag-unknown"><i>?</i>${lb}</span>`;
  if (cam.mode === 'yt') return `<span class="tag tag-live"><i></i>${lb}</span>`;
  if (cam.mode === 'img') return `<span class="tag tag-photo"><i></i>${lb}</span>`;
  return `<span class="tag tag-link"><i>↗</i>${lb}</span>`;
}
function bust(url, sec) { const t = Math.floor(Date.now() / (sec * 1000)); return url + (url.includes('?') ? '&' : '?') + 't=' + t; }
/* 雪球與清單用的預覽圖。回傳 {src, scene}；scene=true 表示是手繪示意圖，不是現場 */
function ytThumb(cam, big) { return `https://i.ytimg.com/vi/${cam.videoId}/${big && !state.saver ? 'hqdefault' : 'mqdefault'}.jpg`; }
function preview(cam, big) {
  // 大雪球與面板用 hqdefault（480×360，4:3、上下有黑邊，CSS 會裁掉）；其餘與省流量模式用 mqdefault（320×180）
  if (cam.mode === 'yt' && cam.videoId) return { src: ytThumb(cam, big), scene: false, hq: !!big && !state.saver };
  if (cam.mode === 'img' && !state.saver) return { src: bust(cam.imageUrl, Math.max(300, cam.refreshSec)), scene: false };
  return { src: cam.sceneSrc, scene: true };
}
const shortName = cam => cam.nameShort || cam.zh;

function buildData(rawCams, rawSpots, rawHealth) {
  const cams = (Array.isArray(rawCams) ? rawCams : []).map(normCam).filter(Boolean);
  const byId = new Map(); cams.forEach(c => { if (!byId.has(c.id)) byId.set(c.id, c); });
  const list = Array.from(byId.values());
  const hl = Array.isArray(rawHealth) ? rawHealth : (rawHealth && typeof rawHealth === 'object') ? Object.keys(rawHealth).map(k => Object.assign({ id: k }, rawHealth[k])) : [];
  hl.forEach(h => { const c = h && byId.get(String(h.id)); if (c && typeof h.health === 'string') { c.health = h.health; c.notLive = h.health === 'degraded' && c.type === 'youtube' && NOT_LIVE_CODES.has(String(h.lastResult || '').split(/[：:]/)[0].trim()); } });
  const spots = [], spotById = new Map(), taken = new Set();
  (Array.isArray(rawSpots) ? rawSpots : []).forEach(s => {
    if (!s || s.id == null) return;
    const sp = { id: String(s.id), zh: String(s.name_zh || (s.name && s.name.zh) || s.id), ja: String(s.name_ja || (s.name && s.name.ja) || ''), region: s.region ? String(s.region) : '', area: s.area ? String(s.area) : '',
      lat: Number(s.lat), lng: Number(s.lng), aliases: Array.isArray(s.aliases) ? s.aliases.map(String) : [], note: s.note ? String(s.note) : '', cams: [] };
    if (spotById.has(sp.id)) return;
    (Array.isArray(s.cameraIds) ? s.cameraIds : []).forEach(id => { const c = byId.get(String(id)); if (c && !taken.has(c.id)) { sp.cams.push(c); taken.add(c.id); } });
    spots.push(sp); spotById.set(sp.id, sp);
  });
  // 防呆：沒被景點檔列到的攝影機，先依自己的 spot 欄位（景點 id、id 的短代號或景點名稱）歸位；
  // 仍找不到就歸到該地區的「其他」。不拿攝影機名稱當景點標題，座標也只取位置已知的攝影機（見下方）。
  list.forEach(c => {
    if (taken.has(c.id)) return;
    let sp = c.spot && (spotById.get(c.spot) || spots.find(s => s.zh === c.spot) || spots.find(s => s.region === c.region && s.id.endsWith('-spot-' + c.spot)));
    if (!sp) {
      const key = '~other:' + c.region + ':' + c.area;
      sp = spotById.get(key);
      if (!sp) { sp = { id: key, zh: (c.area || c.region) + '其他', ja: '', region: c.region, area: c.area, lat: NaN, lng: NaN, aliases: [], note: '', cams: [], derived: true }; spots.push(sp); spotById.set(key, sp); }
    }
    sp.cams.push(c); taken.add(c.id);
  });
  spots.forEach(sp => {
    sp.cams.forEach(c => { c.spotRef = sp; });
    if (sp.derived) { const ps = sp.cams.filter(c => c.hasPos); if (ps.length) { sp.lat = ps.reduce((a, c) => a + c.lat, 0) / ps.length; sp.lng = ps.reduce((a, c) => a + c.lng, 0) / ps.length; } }
    if (!sp.region) sp.region = (sp.cams[0] && sp.cams[0].region) || '其他';
    if (!sp.area) sp.area = (sp.cams[0] && sp.cams[0].area) || '';
    if (!(Number.isFinite(sp.lat) && Number.isFinite(sp.lng))) { const p = sp.cams.find(c => c.hasPos); if (p) { sp.lat = p.lat; sp.lng = p.lng; } }
    sp.hasPos = Number.isFinite(sp.lat) && Number.isFinite(sp.lng) && inHokkaido(sp.lat, sp.lng);
    sp.tName = norm([sp.zh, sp.ja].concat(sp.aliases).join(' ')); sp.tArea = norm(sp.area); sp.tRegion = norm(sp.region);
  });
  // 搜尋字串分三層（名稱與別名／拍攝內容與標籤／地區），相關度排序用；不含營運單位（「札幌テレビ放送」會讓全道的 STV 鏡頭都命中「札幌」）
  list.forEach(c => { c.tName = norm([c.zh, c.ja, c.nameShort].concat(c.aliases).join(' ')); c.tMore = norm([c.viewTarget, c.sceneName].concat(c.showTags).join(' ')); c.tArea = norm(c.area); });
  state.cams = list; state.camById = byId; state.spots = spots; state.spotById = spotById;
  // 收藏裡已不存在的 id 先保留在儲存裡（資料可能只是暫時缺），顯示時略過
}
function norm(s) {
  let t = String(s || ''); try { t = t.normalize('NFKC'); } catch (e) { /* 忽略 */ }
  return t.toLowerCase().replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60)).replace(/[\s・･,，、]+/g, '');
}
async function loadData() {
  const get = async (u, optional) => {
    try { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw new Error(u + ' ' + r.status); return await r.json(); }
    catch (e) { if (optional) return null; throw e; }
  };
  const slowT = setTimeout(() => { if (!state.loaded) { state.slow = true; renderCurrent(true); } }, 10000);
  try {
    const [cams, spots, health] = await Promise.all([get('data/cameras.json'), get('data/spots.json', true), get('data/health.json', true)]);
    buildData(cams, spots, health);
    state.loaded = true; state.loadError = false;
    if (navigator.onLine !== false) store.set('dataAt', Date.now());
  } catch (e) { state.loadError = true; }
  clearTimeout(slowT); state.slow = false;
  TABS.forEach(t => state.dirty.add(t));
  renderBanners(); route();
  if (window.__splashDone) window.__splashDone();   // 資料與首屏就緒（或載入失敗、已顯示錯誤說明）：收掉進站讀取畫面
}

/* ================= 收藏 ================= */
function loadFavs() { const a = store.get('favs', []); state.favs = new Set(Array.isArray(a) ? a.map(String) : []); }
function saveFavs() { if (!store.set('favs', Array.from(state.favs))) toast('這個瀏覽器目前無法儲存收藏（可能是私密瀏覽）。'); }
const favCams = () => state.cams.filter(c => state.favs.has(c.id));
function toggleFav(id) {
  const had = state.favs.has(id), first = !had && state.favs.size === 0;
  if (had) state.favs.delete(id); else state.favs.add(id);
  saveFavs(); markDirty(); renderCurrent(); refreshMarkers();
  if (first) maybeInstallNotice(true);
  return !had;
}

/* ================= SVG 素材（取自選定的 demo，去掉濾鏡，第二筆直接畫進去） ================= */
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" fill="#FBF3D6"/><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" fill="url(#hButter)" stroke="#3A3F4C" stroke-width="1.3" stroke-linejoin="round"/><path d="M4 9.8l5.4-.5 2.8-6.3" fill="none" stroke="#3A3F4C" stroke-width=".7" opacity=".6" stroke-linecap="round"/></svg>';
const STAR_OUT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ln" d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/></svg>';
const SHINE = '<svg class="ball-shine" viewBox="0 0 100 100" aria-hidden="true"><g fill="none" stroke="#fff" stroke-linecap="round"><path d="M19 44Q23 26 41 17" stroke-width="1.6" opacity=".95"/><path d="M23.5 47Q27 32 42 23.5" stroke-width="1" opacity=".8"/><path d="M27 51Q30 38 41 30" stroke-width=".8" opacity=".6"/><path d="M16.5 53q-.5 3.5 1 7" stroke-width="1.3" opacity=".9"/></g></svg>';
const RING = '<svg class="ball-shine ring" viewBox="0 0 100 100" aria-hidden="true"><g fill="none" stroke="var(--line)" stroke-linecap="round"><path d="M57 95L95 57M62 93.5L93.5 62M68 92L92 68M74 90L90 74M80 87L87 80M53 95.5L70 79" stroke-width=".9" opacity=".42"/><ellipse cx="50" cy="50" rx="48.2" ry="47.5" transform="rotate(-12 50 50)" stroke-width="1.5"/><ellipse cx="50.4" cy="49.7" rx="47.3" ry="48.5" transform="rotate(24 50 50)" stroke-width=".9" opacity=".6"/><path d="M5.5 35A47 47 0 0 1 59 3.8" stroke-width="1" opacity=".55"/></g></svg>';
const SQUIG = '<svg class="squig" viewBox="0 0 340 9" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-linecap="round"><path d="M2 3.5q84-2.5 170 0t164-1.2" stroke-width="1.4" vector-effect="non-scaling-stroke"/><path d="M7 6.2q96-1.8 186-.6t120-1.600" stroke-width=".9" opacity=".55" vector-effect="non-scaling-stroke"/></g></svg>';
const guide = text => '<svg class="guide" viewBox="0 0 300 300" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width=".8" opacity=".4" stroke-linecap="round"><path d="M150 6v288M8 150h284" stroke-dasharray="9 5"/><circle cx="150" cy="150" r="129" stroke-dasharray="3 6"/><path d="M144 14h12M144 286h12M14 144v12M286 144v12M40 40l16 16M260 260l-16-16"/></g><g fill="none" stroke="var(--berry-text)" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M252 44q-4 16-21 23M231 67l8-.5M231 67l3.5-7"/></g><text x="204" y="32" transform="rotate(-6 204 32)" fill="var(--berry-text)" font-size="15">' + esc(text) + '</text></svg>';
const HOLLY = '<svg viewBox="0 0 26 26" aria-hidden="true"><path d="M13 14Q5 15 3 8q5 1 6-3 4 2 4 9zM13 14q8 1 10-6-5 1-6-3-4 2-4 9z" fill="url(#hHolly)" stroke="var(--line)" stroke-width="1.1" stroke-linejoin="round"/><circle cx="11" cy="17.5" r="3" fill="url(#hBerry)" stroke="var(--line)" stroke-width="1.1"/><circle cx="16" cy="18.5" r="3" fill="url(#hBerry)" stroke="var(--line)" stroke-width="1.1"/></svg>';
const twice = (id, inner) => `<g id="${id}">${inner}</g><use href="#${id}" transform="translate(.9 -.7)" opacity=".42"/>`;
const decoTree = cls => `<svg class="deco ${cls}" viewBox="-22 -56 44 68" aria-hidden="true">${twice('decoT', '<rect class="il" x="-3" y="-4" width="6" height="12" fill="url(#hWoodD)"/><path class="il" d="M0-50 14-28H7l12 20h-38l12-20h-7z" fill="url(#hHolly)"/><path class="il il-snow" d="M0-50l8 12.5q-8 5-16 0z"/>')}</svg>`;
const decoMan = cls => `<svg class="deco ${cls}" viewBox="-28 -46 56 64" aria-hidden="true">${twice('decoM', '<circle class="il il-snow" cx="0" cy="0" r="15"/><circle class="il il-snow" cx="0" cy="-22" r="10.5"/><path class="il" d="M-9-15q9 5 18 0l2 5q-11 6-22 0z" fill="url(#hBerry)"/><circle cx="-3.5" cy="-25" r="1.5" fill="var(--line)"/><circle cx="3.5" cy="-25" r="1.5" fill="var(--line)"/><path class="il" d="M0-22l9 2-9 2z" fill="#F0A24A" stroke-width="1"/><path class="il" d="M-9-31h18l-2-11h-14z" fill="url(#hHolly)"/>')}</svg>`;
const EMPTY_ART = `<svg viewBox="0 0 170 130" aria-hidden="true">${twice('emptyArt', '<path d="M10 112h150" class="il" fill="none"/><path d="M26 112V98h118v14" class="il" fill="url(#hWood)"/><circle cx="85" cy="56" r="38" fill="var(--glass)" stroke="var(--line)" stroke-width="1.3" stroke-dasharray="7 7" stroke-linecap="round"/><path d="M85 40l4.3 8.8 9.700 1.400-7 6.800 1.700 9.600-8.700-4.600-8.700 4.600 1.700-9.600-7-6.800 9.700-1.400z" fill="none" stroke="var(--line)" stroke-width="1.2" stroke-dasharray="4 5" stroke-linejoin="round" stroke-linecap="round"/><rect x="58" y="90" width="54" height="12" rx="4" class="il" fill="url(#hWoodD)"/><g transform="translate(140 92) scale(.62)"><circle class="il il-snow" cx="0" cy="0" r="15"/><circle class="il il-snow" cx="0" cy="-22" r="10.5"/><path class="il" d="M-6-25q2 2 4 0M2-25q2 2 4 0" fill="none"/><path class="il" d="M0-21l8 2-8 2z" fill="#F0A24A"/></g>')}<text x="150" y="58" font-size="13" font-weight="800" fill="var(--text-soft)">z</text><text x="158" y="46" font-size="10" font-weight="800" fill="var(--text-soft)">z</text></svg>`;
const PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ln" d="M12 21.5s-6.5-5.8-6.5-10.8a6.500 6.500 0 0113 0c0 5-6.500 10.800-6.500 10.800z"/><circle cx="12" cy="10.5" r="2.300" fill="currentColor"/></svg>';
const X_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="ln" d="M6 6l12 12M18 6L6 18" stroke-width="2"/></svg>';
function miniGlobe(kind, fav) {
  const off = kind === 'offline', unk = kind === 'unknown';
  return '<svg viewBox="0 0 30 34" aria-hidden="true"><circle cx="15" cy="14" r="12" fill="' + (off ? 'var(--silver)' : 'var(--glass)') + '" stroke="var(--line)" stroke-width="1.2"/>' +
    (unk ? '<text x="15" y="19.5" text-anchor="middle" font-size="15" font-weight="800" fill="var(--text)">?</text>' :
      '<path d="M4.5 17q5-3.5 10.5-1.500t10.500-1.500q-.5 10-10.500 11T4.500 17z" fill="#fff"/><path d="M15 6l4 6.5h-2l3.200 5.500H9.800l3.200-5.500h-2z" fill="' + (off ? 'url(#hGraph)' : 'url(#hHolly)') + '" stroke="var(--line)" stroke-width=".6" stroke-linejoin="round"/>') +
    '<path d="M7 10q1.5-4 5-5.500" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><rect x="7" y="25" width="16" height="7.5" rx="2.5" fill="url(#hWood)" stroke="var(--line)" stroke-width="1.2"/>' +
    (fav ? '<path d="M24 1.5l1.600 3.300 3.600.5-2.600 2.500.6 3.600-3.200-1.700-3.200 1.700.6-3.600-2.600-2.500 3.600-.5z" fill="#FBF3D6"/><path d="M24 1.5l1.600 3.300 3.600.5-2.600 2.500.6 3.600-3.200-1.700-3.200 1.700.6-3.600-2.600-2.500 3.600-.5z" fill="url(#hButter)" stroke="#26334D" stroke-width="1" stroke-linejoin="round"/>' : '') + '</svg>';
}
const PILE_SVG = (() => {
  const g = (x, y) => `<g transform="translate(${x} ${y})"><circle cx="13" cy="12" r="10.5" fill="var(--glass)" stroke="var(--line)" stroke-width="1.2"/><path d="M4 15q4.5-3 9-1.300t9-1.300q-.5 8.600-9 9.300T4 15z" fill="#fff"/><path d="M13 5l3.400 5.500h-1.700l2.800 4.700H8.500l2.800-4.700H9.600z" fill="url(#hHolly)"/><rect x="6" y="21.5" width="14" height="6.5" rx="2.2" fill="url(#hWood)" stroke="var(--line)" stroke-width="1.2"/></g>`;
  return '<svg viewBox="0 0 52 50" aria-hidden="true">' + g(1, 20) + g(25, 20) + g(13, 1) + '</svg>';
})();

/* ================= 雪球、清單列 ================= */
function ballHtml(cam, size) {
  const lg = size === 'lg', th = size === 'thumb', pv = preview(cam, lg), st = camState(cam);
  const fx = cam.focus && Number.isFinite(Number(cam.focus.x)) ? `--fx:${Number(cam.focus.x)}%;` : '', fy = cam.focus && Number.isFinite(Number(cam.focus.y)) ? `--fy:${Number(cam.focus.y)}%;` : '';
  return `<span class="ball${pv.scene ? ' is-scene' : ''}" style="${fx}${fy}">` +
    `<img class="shot${pv.hq ? ' hq' : ''}" src="${esc(pv.src)}" data-scene="${esc(cam.sceneSrc)}" alt="" loading="lazy" decoding="async" ${pv.hq ? 'width="480" height="360"' : 'width="320" height="180"'} referrerpolicy="strict-origin-when-cross-origin">` +
    (lg ? '<span class="ball-snow"></span>' : '') +
    (st === 'offline' || st === 'offseason' ? '<span class="veil" aria-hidden="true">Zz</span>' : st === 'unknown' ? '<span class="veil" aria-hidden="true">?</span>' : '') +
    RING + (lg ? SHINE + '<span class="ball-sweep"></span>' : '') +
    (!th && state.favs.has(cam.id) ? '<span class="ball-star">' + STAR + '</span>' : '') +
    (th ? '' : '<span class="flurry"></span>') + '</span>';
}
function camDist(cam) {
  const c = state.center; if (!c || !cam.hasPos) return null;
  return { km: haversine(c.lat, c.lng, cam.lat, cam.lng), approx: (c.acc > 1000) || cam.approx };
}
/* 預設中心（札幌）不是使用者的位置：只有「我附近」頁（上方有寫明以札幌為中心）才在雪球上標距離 */
const distText = cam => { if (isDefault() && state.tab !== 'nearby') return ''; const d = camDist(cam); return d ? fmtDist(d.km, d.approx) : ''; };
/* 木牌上的名稱：括號內、括號外各包成一個不拆開的區塊，換行點優先落在括號前後，不會落在括號中間（一行放不下才在區塊內換行） */
const plateName = s => { const parts = esc(s).split(/(（[^（）]*）|\([^()]*\))/).filter(Boolean); return parts.length < 2 ? parts.join('') : parts.map(t => `<span class="nb">${t}</span>`).join(''); };
function globeHtml(cam, size, i) {
  const st = camState(cam), dt = distText(cam), pv = preview(cam);
  const place = [cam.region, cam.area].filter(Boolean).join('・');
  const label = [cam.zh, place, dt && '距離' + dt, stLabel(cam, st), pv.scene && '示意圖', state.favs.has(cam.id) && '已收藏'].filter(Boolean).join('，');
  return `<button type="button" class="globe globe--${size} ${stClass(st)}" data-cam="${esc(cam.id)}" style="--d:${(-(i || 0) * 1.3).toFixed(1)}s" aria-label="${esc(label)}">` +
    `<span class="g-body">${ballHtml(cam, size)}<span class="base"><span class="collar"></span><span class="plate"><span class="nm">${plateName(shortName(cam))}</span>${size !== 'lg' ? '' : cam.zh !== shortName(cam) ? `<small>${esc(cam.zh)}</small>` : cam.ja ? `<small lang="ja">${esc(cam.ja)}</small>` : ''}</span></span></span>` +
    `<span class="meta"><span>${esc(place)}${dt ? `　<b>${esc(dt)}</b>` : ''}</span><span class="tags">${tagHtml(cam)}${pv.scene ? `<span class="tag tag-demo">${state.saver && cam.mode === 'img' ? '點一下看畫面' : '示意圖'}</span>` : ''}</span></span></button>`;
}
function rowHtml(cam) {
  const st = camState(cam), dt = distText(cam);
  return `<button type="button" class="row ${stClass(st)}" data-cam="${esc(cam.id)}"><span class="thumb">${ballHtml(cam, 'thumb')}${state.favs.has(cam.id) ? '<span class="st">' + STAR + '</span>' : ''}</span>` +
    `<span class="mid"><span class="nm">${esc(cam.zh)}</span>${cam.ja ? `<span class="jp" lang="ja">${esc(cam.ja)}</span>` : ''}` +
    (cam.showTags.length ? '<span class="tg">' + cam.showTags.slice(0, 4).map(t => `<span>${esc(t)}</span>`).join('') + '</span>' : '') + '</span>' +
    `<span class="rt">${dt ? esc(dt) : cam.noPos ? '<span class="sub">位置未公開</span>' : ''}${tagHtml(cam)}<span class="sr">${state.favs.has(cam.id) ? '，已收藏' : ''}</span></span></button>`;
}
function skeleton(n) {
  let o = '<div class="grid2 skel" aria-hidden="true">';
  for (let i = 0; i < n; i++) o += '<span class="globe globe--sm"><span class="g-body"><span class="ball">' + RING + '</span><span class="base"><span class="collar"></span><span class="plate">　</span></span></span></span>';
  return o + '</div>';
}
function loadingHtml() {
  if (state.loadError) return '<div class="empty" role="alert"><h3>攝影機清單載入失敗</h3><p>可能是訊號不穩。請確認網路後再試一次。</p><button type="button" class="btn primary" data-act="reload-data">再試一次</button></div>';
  return (state.slow ? '<p class="msg" role="status">訊號較弱，仍在載入…<small>可以稍等，或按下面的按鈕重試。</small></p><button type="button" class="btn" data-act="reload-data">重試</button>' : '<p class="sr" role="status">載入中</p>') + (state.showSkel ? skeleton(4) : '');
}
/* 只讓畫面內的雪球輕晃 */
const wobbleIO = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle('in-view', e.isIntersecting)), { rootMargin: '40px' }) : null;
function watchGlobes(el) { if (wobbleIO && !reduced()) $$('.globe', el).forEach(g => wobbleIO.observe(g)); }

/* ================= 我附近 ================= */
/* 預設中心：札幌市中心（大通公園）。使用者 2026-12-12 指定：一進站就以札幌列出附近鏡頭，不先問定位、不先要人選地點。
   kind 'default' 不是使用者的位置：不畫「你在這裡」、文案不說「離你」。ref 對應景點選單裡的大通公園。 */
const DEFAULT_CENTER = { kind: 'default', lat: 43.0599, lng: 141.3475, acc: 0, label: '札幌', ref: 's:douou-spot-odori' };
const isDefault = () => !state.center || state.center.kind === 'default';
const GEO_KEEP = 864e5;   // 上次定位記 24 小時；更久就回到札幌（人多半已經移動了）
function setCenter(c) { state.center = c || Object.assign({}, DEFAULT_CENTER); state.nearLimit = 25; markDirty(); }
function areaOf(lat, lng) {
  let best = null, bd = 1e9;
  state.cams.forEach(c => { if (!c.hasPos) return; const d = haversine(lat, lng, c.lat, c.lng); if (d < bd) { bd = d; best = c; } });
  return best && bd < 40 && best.area ? best.area : '北海道';
}
function locate(done) {
  const fin = ok => { markDirty(); renderCurrent(); updateMe(); if (done) done(ok); };
  if (!('geolocation' in navigator)) { state.geo = { status: 'unavailable' }; return fin(false); }
  state.geo = { status: 'locating' }; if (state.tab === 'nearby') renderNearby();
  navigator.geolocation.getCurrentPosition(pos => {
    const lat = pos.coords.latitude, lng = pos.coords.longitude, acc = pos.coords.accuracy || 0;
    if (!inHokkaido(lat, lng) || acc > 50000) {   // 不在北海道，或誤差大到連在哪個地區都分不出來：退回札幌（手動選過的地點則維持）
      state.geo = { status: inHokkaido(lat, lng) ? 'coarse' : 'outside' }; store.del('lastGeo');
      if (state.center.kind === 'geo') setCenter(null);
      return fin(false);
    }
    const me = { kind: 'geo', lat, lng, acc, ts: Date.now() };
    store.set('lastGeo', me); store.del('manual');
    state.geo = { status: 'ok' }; state.pickerOpen = false; setCenter(me); fin(true);
  }, err => {
    state.geo = { status: err && err.code === 1 ? 'denied' : err && err.code === 3 ? 'timeout' : 'unavailable' };
    const last = store.get('lastGeo');
    if (err && err.code !== 1 && last && Number.isFinite(last.lat) && Date.now() - last.ts < GEO_KEEP && state.center.kind !== 'manual') setCenter(Object.assign({}, last, { kind: 'geo', stale: true }));
    fin(false);
  }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });   // 預設 timeout 是 Infinity，一定要明確設定
}
/* 地區的中心＝該地區攝影機最多的景點（平均座標會被外圍景點拉走，例如小樽被積丹、余市拉遠）；同數量時取較靠近各景點中位數座標的 */
function areaCenterSpot(area) {
  const ps = state.spots.filter(s => s.area === area && s.hasPos);
  if (!ps.length) return null;
  const med = a => { const v = a.slice().sort((x, y) => x - y), m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  // 札幌例外：本站預設的「札幌」就是大通公園；照台數會選到 5 公里外的「札幌北部街景」（把北區、東區、西區的路口鏡頭收在一起的景點）
  const dflt = area === DEFAULT_CENTER.label && ps.find(s => 's:' + s.id === DEFAULT_CENTER.ref);
  if (dflt) return dflt;
  const mLat = med(ps.map(s => s.lat)), mLng = med(ps.map(s => s.lng));
  return ps.map(s => ({ s, n: s.cams.length, d: haversine(mLat, mLng, s.lat, s.lng) })).sort((a, b) => b.n - a.n || a.d - b.d)[0].s;
}
function pickCenter(val) {
  if (!val) return;
  let c = null;
  if (val.startsWith('a:')) {
    const area = val.slice(2), s = areaCenterSpot(area);
    if (s) c = { kind: 'manual', lat: s.lat, lng: s.lng, acc: 0, label: area, ref: val };
  } else {
    const s = state.spotById.get(val.slice(2));
    if (s && s.hasPos) c = { kind: 'manual', lat: s.lat, lng: s.lng, acc: 0, label: s.zh, ref: val };
  }
  if (!c) return;
  store.set('manual', c); state.pickerOpen = false;
  if (state.geo.status !== 'ok') state.geo = { status: 'idle' };
  setCenter(c); renderCurrent(); updateMe();
  toast('已改用「' + c.label + '」當中心');
}
function pickerHtml() {
  // 地區籤：人工清單裡標為主要、而且資料裡真的有攝影機的地區，依清單順序
  const seen = new Set(), top = [];
  byArea(state.spots.filter(s => s.hasPos && s.area && s.cams.length), s => s).forEach(s => { if (seen.has(s.area)) return; seen.add(s.area); const i = areaIdx(s.area); if (i >= 0 && AREAS[i][1]) top.push([s.area]); });
  const groups = new Map();
  byArea(state.spots.filter(s => s.hasPos), s => s).forEach(s => { const k = [s.region, s.area].filter(Boolean).join('・') || '其他'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); });
  const cur = state.center.kind !== 'geo' ? state.center.ref || '' : '';
  return '<div class="panel framed" id="picker"><h3 id="pickerH">更換地點</h3><p class="sub">不用開定位。選一個地區或景點，就依它的位置排出最近的鏡頭。</p>' +
    '<div class="chips" role="group" aria-label="選擇地區">' + top.map(a => `<button type="button" class="chip" data-center="a:${esc(a[0])}" aria-pressed="${cur === 'a:' + a[0]}"><span>${esc(a[0])}</span></button>`).join('') + '</div>' +
    '<label class="field">或選一個景點<select id="pickSpot"><option value="">請選擇景點…</option>' +
    Array.from(groups.entries()).map(g => `<optgroup label="${esc(g[0])}">` + g[1].map(s => `<option value="s:${esc(s.id)}"${cur === 's:' + s.id ? ' selected' : ''}>${esc(s.zh)}</option>`).join('') + '</optgroup>').join('') +
    '</select></label></div>';
}
function renderNearby() {
  const p = $('#page-nearby'), c = state.center, g = state.geo, dflt = c.kind === 'default';
  let h = `<div><h2 class="h2" id="h-nearby">${HOLLY}${c.kind === 'geo' ? '離你最近的雪球' : dflt ? '札幌市中心附近的雪球' : '離這裡最近的雪球'}</h2>${SQUIG}</div>`;
  if (!state.loaded) { p.innerHTML = h + loadingHtml(); return; }
  // 定位失敗一律一行說明，清單照常列出（退回札幌；選過地點或有舊位置就沿用）
  const why = { denied: '沒有取得定位權限', unavailable: '目前抓不到你的位置', timeout: '定位逾時', outside: '你目前不在北海道', coarse: '定位不夠準確' }[g.status];
  if (why) h += `<p class="msg" role="status">${why}，${c.kind === 'geo' ? '先沿用之前的位置' : '先以' + (dflt ? '札幌' : '「' + esc(c.label) + '」') + '為中心'}。</p>`;
  if (g.status === 'locating') h += '<p class="msg" role="status">正在找你的位置…<small>最多等 10 秒。</small></p>';
  {
    const title = c.kind === 'geo' ? '你在 ' + esc(areaOf(c.lat, c.lng)) + ' 一帶' : '以' + (dflt ? '札幌' : ' ' + esc(c.label) + ' ') + '為中心';
    const sub = c.kind === 'geo' ? (c.stale ? '使用 ' + ago(c.ts) + '的位置' : c.acc > 1000 ? '位置為約略值（±' + Math.max(1, Math.round(c.acc / 1000)) + ' 公里）' : '依直線距離由近到遠排好了') : dflt ? '大通公園起算，由近到遠' : '依直線距離由近到遠';
    h += `<div class="here framed">${PIN}<div class="txt"><b>${title}</b><span>${sub}</span></div><div class="acts2">` +
      `<button type="button" class="mini-btn" data-act="locate"${g.status === 'locating' ? ' disabled' : ''}>${c.kind === 'geo' ? '重新定位' : '使用我的位置'}</button>` +
      `<button type="button" class="mini-btn plain" data-act="picker" aria-expanded="${state.pickerOpen}">更換地點</button></div></div>`;
    if (state.pickerOpen) h += pickerHtml();
  }
  h += installHintHtml();
  if (c) {
    const all = state.cams.filter(x => x.hasPos).map(x => ({ cam: x, km: haversine(c.lat, c.lng, x.lat, x.lng) })).sort((a, b) => a.km - b.km);
    const R = state.radius, eff = R ? R + (c.acc > 1000 ? c.acc / 1000 : 0) : Infinity;
    let list = all.filter(x => x.km <= eff), note = '';
    if (!list.length && all.length) { list = all.slice(0, 5); note = `<p class="msg" role="status">${R} 公里內沒有鏡頭，以下是最近的 ${list.length} 個。</p>`; }
    h += '<div class="chips" role="group" aria-label="距離範圍"><span class="lab">範圍</span>' + [5, 20, 50, 0].map(r => `<button type="button" class="chip" data-radius="${r}" aria-pressed="${R === r}"><span>${r ? r + ' 公里' : '全部'}</span></button>`).join('') + '</div>' + note;
    if (!all.length) h += '<p class="none">目前沒有可顯示位置的攝影機。</p>';
    else {
      // 大雪球：範圍內「可在站內直接看、而且狀態已確認」的最近一台；沒有才退回最近的一台。其餘全部保留，仍依距離排
      let hi = list.findIndex(x => x.cam.mode !== 'link' && camState(x.cam) === 'live'); if (hi < 0) hi = 0;
      const hero = list[hi].cam, others = list.filter((x, i) => i !== hi), rest = others.slice(0, state.nearLimit - 1), left = others.length - rest.length;
      const call = hi === 0 ? (c.kind === 'geo' ? '離你最近！' : dflt ? '離市中心最近！' : '離這裡最近！') : hero.mode === 'yt' ? '最近的直播！' : '最近的畫面！';
      h += '<div class="nearby-body"><div class="col-hero"><div class="hero">' + guide(call) + decoTree('l') + decoMan('r') + globeHtml(hero, 'lg', 0) + '</div></div><div class="col-rest">' +
        (rest.length ? `<div><h2 class="h2">${hi === 0 ? '再走遠一點' : '附近的其他鏡頭'}</h2><p class="sub">${hi === 0 ? '' : '大雪球是最近一台能直接在這裡看的。'}點一下雪球，搖一搖就看得到現場。距離是直線距離，由近到遠，共 ${list.length} 台。</p></div><div class="grid2">` + rest.map((x, i) => globeHtml(x.cam, 'sm', i + 1)).join('') + '</div>' : '<p class="sub">這個範圍內只有這一台。把範圍放大看看。</p>') +
        (left > 0 ? `<button type="button" class="btn" data-act="more">再看 ${Math.min(24, left)} 台</button>` : '') + '</div></div>';
    }
  }
  p.innerHTML = h; watchGlobes(p);
}

/* ================= 景點 ================= */
function filterActive() { const f = state.filter; return !!(f.q || f.types.size || f.scenes.size || f.favOnly); }
function camPass(cam) {
  const f = state.filter;
  if (f.types.size && !f.types.has(cam.mode)) return false;
  if (f.scenes.size && !f.scenes.has(cam.sceneName)) return false;
  return !(f.favOnly && !state.favs.has(cam.id));
}
/* 搜尋相關度：名稱、短名、別名命中 3 分（開頭就命中再加 1）；拍攝內容與標籤 2 分；只有地區命中 1 分；只有大區命中 0.5 分 */
const hitName = (t, q) => t.includes(q) ? (t.startsWith(q) ? 4 : 3) : 0;
/* 依目前篩選回傳 [{spot, cams, score}]；地圖與清單共用。有搜尋字時依相關度由高到低排 */
function filteredSpots() {
  const f = state.filter, q = norm(f.q), hard = f.types.size || f.scenes.size || f.favOnly, out = [];
  state.spots.forEach((sp, idx) => {
    const pass = sp.cams.filter(camPass);
    if (!q) { if (pass.length || (!sp.cams.length && !hard)) out.push({ spot: sp, cams: pass, score: 0, idx }); return; }
    const spName = hitName(sp.tName, q), spScore = spName || (sp.tArea.includes(q) ? 1 : sp.tRegion.includes(q) ? 0.5 : 0);
    const scored = pass.map((c, i) => ({ c, i, s: hitName(c.tName, q) || (c.tMore.includes(q) ? 2 : c.tArea.includes(q) ? 1 : 0) }));
    // 景點本身命中（名稱或地區）就整組列出，命中的鏡頭排前面；否則只列命中的鏡頭
    const cams = (spScore ? scored : scored.filter(x => x.s)).sort((a, b) => b.s - a.s || a.i - b.i).map(x => x.c);
    const score = Math.max(spScore, scored.reduce((m, x) => Math.max(m, x.s), 0));
    if (cams.length) out.push({ spot: sp, cams, score, idx });
    else if (!sp.cams.length && !hard && spScore) out.push({ spot: sp, cams: [], score: spScore, idx });
  });
  if (q) out.sort((a, b) => b.score - a.score || (b.cams.length > 0) - (a.cams.length > 0) || a.idx - b.idx);
  return out;
}
const NO_CAM = '目前沒有公開攝影機';
/* 沒有攝影機的景點說明；資料的 note 已經含這句就不再重複 */
const noCamNote = sp => { const n = (sp.note || '').trim(); return n.includes(NO_CAM) ? n : NO_CAM + '。' + n; };
function renderSpots() {
  const p = $('#page-spots');
  if (!state.loaded) { p.innerHTML = `<div><h2 class="h2" id="h-spots">${HOLLY}全部景點</h2></div>` + loadingHtml(); p.dataset.built = ''; return; }
  if (!p.dataset.built) {
    // 場景籤用每台都有的 scene（11 類），不用只有部分攝影機才填的 tags，篩出來的數量才對得上
    const scCount = new Map(); state.cams.forEach(c => scCount.set(c.sceneName, (scCount.get(c.sceneName) || 0) + 1));
    const scenes = Array.from(scCount.entries()).sort((a, b) => b[1] - a[1]).map(t => t[0]);
    const modes = new Set(state.cams.map(c => c.mode));
    const TYPES = [['yt', '即時影像'], ['img', '定時照片'], ['link', '外部連結']].filter(t => modes.has(t[0]));
    p.innerHTML = `<div><h2 class="h2" id="h-spots">${HOLLY}全部景點</h2><p class="sub">北海道各地公開的即時影像，依地區整理好了。點開一個地區，再點一台，就能看那裡現在的樣子。</p></div>` +
      '<label class="search"><span class="sr">搜尋景點</span><svg viewBox="0 0 24 24" aria-hidden="true"><circle class="ln" cx="10.5" cy="10.5" r="6.5"/><path class="ln" d="M15.5 15.5L21 21"/></svg><input id="q" type="search" enterkeyhint="search" placeholder="找景點，例如 小樽、函館" autocomplete="off" autocapitalize="off" spellcheck="false"></label>' +
      '<div class="filters"><div class="chips" role="group" aria-label="類型篩選">' + TYPES.map(t => `<button type="button" class="chip" data-ftype="${t[0]}" aria-pressed="false"><span>${t[1]}</span></button>`).join('') +
      '<button type="button" class="chip" data-ffav="1" aria-pressed="false"><span>只看收藏</span></button></div>' +
      (scenes.length ? '<div class="chips" role="group" aria-label="場景篩選">' + scenes.map(t => `<button type="button" class="chip" data-fscene="${esc(t)}" aria-pressed="false"><span>${esc(t)}</span></button>`).join('') + '</div>' : '') + '</div>' +
      '<div class="count" id="spotCount" role="status"></div><div id="spotlist"></div>';
    p.dataset.built = '1';
    $('#q', p).value = state.filter.q;
    let t = 0;
    $('#q', p).addEventListener('input', e => { state.filter.q = e.target.value.trim(); state.shutAreas.clear(); clearTimeout(t); t = setTimeout(() => { renderSpotList(); state.dirty.add('map'); }, 120); });
    $('#q', p).addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
  }
  const f = state.filter;
  $$('[data-ftype]', p).forEach(b => b.setAttribute('aria-pressed', String(f.types.has(b.dataset.ftype))));
  $$('[data-fscene]', p).forEach(b => b.setAttribute('aria-pressed', String(f.scenes.has(b.dataset.fscene))));
  $$('[data-ffav]', p).forEach(b => b.setAttribute('aria-pressed', String(f.favOnly)));
  renderSpotList();
}
function renderSpotList() {
  const box = $('#spotlist'); if (!box) return;
  const res = filteredSpots(), nCam = res.reduce((a, r) => a + r.cams.length, 0);
  $('#spotCount').innerHTML = `${nCam} 台攝影機・${res.length} 個景點` + (filterActive() ? '<button type="button" class="linkish" data-act="clear-filter">清除篩選</button>' : '');
  if (!res.length) {
    box.innerHTML = `<p class="none">${state.filter.q ? '找不到符合「' + esc(state.filter.q) + '」的景點。試試其他關鍵字，或清除篩選。' : '沒有符合篩選的景點。可以清除篩選再看看。'}</p>`; return;
  }
  // 有搜尋字：不分區，直接依相關度列出（景點旁標地區）
  if (state.filter.q) { areaLists = new Map(); box.innerHTML = '<div class="rows">' + res.map(r => spotGroupHtml(r, true)).join('') + '</div>'; return; }
  // 沒有搜尋字：大區 → 地區（人工排序）。地區預設摺疊，點開才畫出裡面的景點；只用籤篩選時自動展開有結果的地區
  areaLists = new Map();
  const regions = new Map();
  byArea(res, r => r.spot).forEach(r => {
    const rk = r.spot.region || '其他', ak = r.spot.area || '其他', key = rk + '|' + ak;
    if (!regions.has(rk)) regions.set(rk, []);
    if (!areaLists.has(key)) { areaLists.set(key, { key, name: ak, list: [] }); regions.get(rk).push(key); }
    areaLists.get(key).list.push(r);
  });
  areaLists.forEach(a => { a.list = a.list.filter(r => r.cams.length).concat(a.list.filter(r => !r.cams.length)); });   // 有攝影機的景點排前面
  box.innerHTML = Array.from(regions.entries()).map(([rk, keys]) => {
    const n = keys.reduce((a, k) => a + areaLists.get(k).list.reduce((x, r) => x + r.cams.length, 0), 0);
    return `<section class="region"><h3>${esc(rk)}<small>${keys.length} 個地區・${n} 台</small></h3><div class="areas">` + keys.map(areaHtml).join('') + '</div></section>';
  }).join('');
}
let areaLists = new Map();
const CHEV = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path class="ln" d="M6 9.5l6 6 6-6"/></svg>';
function spotGroupHtml(r, withArea) {
  const sp = r.spot;
  return `<div class="spot-g"><div class="spot-h"><span>${esc(sp.zh)}</span>${withArea && sp.area && sp.area !== sp.zh ? `<small>${esc(sp.area)}</small>` : ''}${sp.ja && sp.ja !== sp.zh ? `<small lang="ja">${esc(sp.ja)}</small>` : ''}</div>` +
    (r.cams.length ? r.cams.map(rowHtml).join('') : `<p class="spot-note">${esc(noCamNote(sp))}</p>`) + '</div>';
}
const areaIsOpen = key => (state.filter.types.size || state.filter.scenes.size || state.filter.favOnly) ? !state.shutAreas.has(key) : state.openAreas.has(key);
function areaHtml(key) {
  const a = areaLists.get(key), open = areaIsOpen(key), n = a.list.reduce((x, r) => x + r.cams.length, 0), id = 'area-' + (Array.from(areaLists.keys()).indexOf(key));
  const names = a.list.filter(r => r.spot.zh !== a.name).slice(0, 3).map(r => r.spot.zh).join('、');
  return `<div class="area" data-area-box="${esc(key)}"><button type="button" class="area-h" data-area="${esc(key)}" aria-expanded="${open}" aria-controls="${id}">` +
    `<span class="at"><b>${esc(a.name)}</b><small>${n} 台${a.list.length > 1 ? '・' + a.list.length + ' 個景點' : ''}</small>${names ? `<span class="pv">${esc(names)}${a.list.length > 3 ? '…' : ''}</span>` : ''}</span>${CHEV}</button>` +
    (open ? `<div class="rows" id="${id}">` + a.list.map(r => spotGroupHtml(r)).join('') + '</div>' : '') + '</div>';
}
function toggleArea(key) {
  const set = (state.filter.types.size || state.filter.scenes.size || state.filter.favOnly) ? state.shutAreas : state.openAreas, wasOpen = areaIsOpen(key);
  if (set.has(key)) set.delete(key); else set.add(key);
  const box = $$('[data-area-box]').find(el => el.dataset.areaBox === key); if (!box || !areaLists.has(key)) return;
  box.insertAdjacentHTML('afterend', areaHtml(key)); const nu = box.nextElementSibling; box.remove();
  const b = $('.area-h', nu); if (b) b.focus({ preventScroll: true });
  if (wasOpen && nu.getBoundingClientRect().top < (parseFloat(getComputedStyle(root).getPropertyValue('--top-h')) || 0)) nu.scrollIntoView({ block: 'start' });   // 收合後標題跑到畫面外時拉回來
}

/* ================= 收藏與設定 ================= */
function switchHtml(key, on, title, desc) {
  return `<button type="button" class="switch" role="switch" aria-checked="${on}" data-switch="${key}"><span class="lbl2"><b>${title}</b><span>${desc}</span></span><span class="knob" aria-hidden="true"></span></button>`;
}
const IOS_STEPS = '<ol class="steps"><li>點 Safari 的 <svg viewBox="0 0 24 24" aria-label="分享圖示" role="img"><path class="ln" d="M12 15V3.5M8 7l4-4 4 4M7 11H5.500v9.500h13V11H17"/></svg> 分享，或 <svg viewBox="0 0 24 24" aria-label="更多圖示" role="img"><circle class="ln" cx="12" cy="12" r="9"/><circle cx="7.5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="16.5" cy="12" r="1.2" fill="currentColor"/></svg>「⋯」選單裡的「分享」。</li><li>選「加入主畫面」（清單裡沒有就往下捲，點「編輯動作」加入）。</li><li>確認「以網頁 App 開啟」是開的，再點「加入」。</li></ol><p class="sub">加到主畫面後，收藏比較不會被清掉。安裝後到收藏頁「貼上收藏」，就能把收藏帶過來。</p>';
function installPanel() {
  if (inAppBrowser) return '<p class="sub">請先用 Safari 或 Chrome 開啟這個網站，才能加到主畫面。</p>';
  if (deferredInstall) return '<p class="sub">像 App 一樣一點就開，訊號不好時也能看清單。</p><button type="button" class="btn primary tall" data-act="install">安裝到主畫面</button>';
  if (isIOS) return IOS_STEPS;
  return '<p class="sub">在瀏覽器的選單裡選「安裝」或「加到主畫面」，就能像 App 一樣一點就開，訊號不好時也能看清單。</p>';
}
function renderFavs() {
  const p = $('#page-favs'), list = favCams();
  let h = `<div><h2 class="h2" id="h-favs">${HOLLY}我的雪球架</h2>${state.loaded && list.length ? `<p class="sub">亮著星星的 ${list.length} 顆雪球</p>` : ''}</div>`;
  if (!state.loaded) h += loadingHtml();
  else if (list.length) h += '<div class="grid2">' + list.map((c, i) => globeHtml(c, 'sm', i)).join('') + '</div>';
  else h += `<div class="empty">${EMPTY_ART}<h3>還沒有收藏</h3><p>點景點旁的 ☆ 就能加入：打開任一顆雪球，按「加入收藏」，它就會亮起星星、住進這一頁。</p><a class="btn primary" href="#spots">去看全部景點</a></div>`;
  const theme = store.get('theme');
  h += '<div class="settings-grid"><section class="panel framed" aria-labelledby="h-set"><h3 id="h-set">設定</h3><div class="settings">' +
    switchHtml('saver', state.saver, '省流量模式', '不自動載入照片與地圖、關閉飄雪，直播 2 分鐘後自動停止。漫遊時建議開啟。') +
    switchHtml('snow', !root.classList.contains('no-snow'), '飄雪動畫', '背景的雪花與雪球裡的雪。') +
    '<div class="seg chips" role="group" aria-label="外觀"><span class="lab">外觀</span>' + [['', '跟隨系統'], ['light', '白天'], ['dark', '夜晚']].map(t => `<button type="button" class="chip" data-theme-set="${t[0]}" aria-pressed="${(theme || '') === t[0]}"><span>${t[1]}</span></button>`).join('') + '</div>' +
    '</div><div class="btn-row"><button type="button" class="btn" data-act="reload">重新整理</button></div>' +
    `<p class="sub">版本 ${VERSION}${store.get('dataAt') ? '・資料更新於 ' + esc(dayLabel(store.get('dataAt'))) : ''}</p></section>` +
    '<section class="panel framed" aria-labelledby="h-move"><h3 id="h-move">收藏搬家</h3><p class="sub">收藏只存在這支手機的這個瀏覽器裡。Safari 和主畫面 App 不共用，太久沒開也可能被清掉。把它複製成一段文字，就能在另一邊貼回來。</p>' +
    `<div class="btn-row"><button type="button" class="btn" data-act="export"${list.length ? '' : ' disabled'}>複製我的收藏</button><button type="button" class="btn" data-act="import-open" aria-expanded="false">貼上收藏</button></div>` +
    '<div id="importBox" hidden><label class="field">把複製的收藏文字貼在這裡<textarea id="importText" rows="3" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea></label><div class="btn-row" style="margin-top:10px"><button type="button" class="btn primary" data-act="import">加入這些收藏</button></div></div></section>' +
    (isInstalled() ? '' : `<section class="panel framed" aria-labelledby="h-inst"><h3 id="h-inst">加到主畫面</h3>${installPanel()}</section>`) +
    `<section class="panel framed" aria-labelledby="h-about"><h3 id="h-about">關於</h3><p class="sub">這裡收錄北海道各景點的公開即時影像連結。映像・画像の著作権は各配信元に帰属します；本站不轉存、不代理任何畫面。直播與照片可能隨時中斷或更換網址。${contactHtml()}</p><p class="sub">日本比台灣快 1 小時；頁面上的時間都以日本時間標示。</p></section></div>`;
  p.innerHTML = h; watchGlobes(p);
}
/* 下架／聯絡的說明。PROJECT_URL 還沒填時整句不顯示，不放沒有去處的連結 */
function contactHtml() { const u = safeUrl(PROJECT_URL); return u ? `營運單位若希望移除連結，請到${ext(u, '本站的專案頁面 ↗')}聯絡，我們會盡快處理。` : ''; }
function exportFavs() {
  const text = '雪球追景收藏:' + favCams().map(c => c.id).join(',');
  const fallback = () => { const b = $('#importBox'), t = $('#importText'); if (!b || !t) return; b.hidden = false; t.value = text; t.focus(); t.select(); toast('無法自動複製，請手動複製框裡的文字。'); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast('已複製 ' + favCams().length + ' 個收藏。到另一邊的收藏頁「貼上收藏」。'), fallback); else fallback();
}
function importFavs(text) {
  const body = String(text || '').replace(/^[^:：]*[:：]/, '');
  const ids = (body.match(/[\w~-]+/g) || []);
  let add = 0, miss = 0, dup = 0;
  ids.forEach(id => { if (!state.camById.has(id)) miss++; else if (state.favs.has(id)) dup++; else { state.favs.add(id); add++; } });
  if (!ids.length || !(add + dup)) return toast('沒有讀到收藏。請貼上「複製我的收藏」產生的文字。');
  if (add) { saveFavs(); markDirty(); refreshMarkers(); }
  renderCurrent();
  toast(`已加入 ${add} 個收藏` + (dup ? `，${dup} 個原本就有` : '') + (miss ? `，略過 ${miss} 個已不存在的` : '') + '。');
}

/* ================= 設定：主題、飄雪、省流量 ================= */
const isDark = () => { const t = root.getAttribute('data-theme'); return t ? t === 'dark' : mqDark.matches; };
function syncTheme() {
  const d = isDark(), manual = root.getAttribute('data-theme');
  $('#btnTheme').setAttribute('aria-pressed', String(d)); $('#themeLbl').textContent = d ? '夜晚' : '白天';
  $$('meta[name="theme-color"]').forEach(m => { m.content = manual ? (d ? '#2E3A4C' : '#F3EDDF') : (m.media.includes('dark') ? '#2E3A4C' : '#F3EDDF'); });
}
function setTheme(t) { if (t) { root.setAttribute('data-theme', t); store.set('theme', t); } else { root.removeAttribute('data-theme'); store.del('theme'); } syncTheme(); }
function syncSnow() {
  const on = !root.classList.contains('no-snow');
  $('#btnSnow').setAttribute('aria-pressed', String(on)); $('#snowLbl').textContent = on ? '飄雪中' : '雪停了'; $('#snowSlash').toggleAttribute('hidden', on);
}
function setSnow(on, remember = true) { root.classList.toggle('no-snow', !on); if (remember) store.set('snow', on); syncSnow(); }
function buildAmbient() {
  let o = '';
  for (let i = 0; i < 20; i++) { const s = 4 + Math.random() * 7; o += `<i style="left:${(Math.random() * 100).toFixed(1)}%;width:${s.toFixed(1)}px;height:${s.toFixed(1)}px;--sway:${((Math.random() * 2 - 1) * 36).toFixed(0)}px;animation-duration:${(11 + Math.random() * 12).toFixed(1)}s;animation-delay:${(-Math.random() * 22).toFixed(1)}s;opacity:${(.5 + Math.random() * .4).toFixed(2)}"></i>`; }
  $('#ambient').innerHTML = o;
}
function updateSnowPause() { root.classList.toggle('snow-paused', document.hidden || !!state.openCam || state.tab === 'map' || state.saver); }
function setSaver(on) {
  state.saver = on; store.set('saver', on); root.classList.toggle('saver', on);
  if (on) { setSnow(false, false); checkFontCache(); } else { root.classList.remove('no-webfont'); setSnow(store.get('snow') !== false && !reduced(), false); }
  updateSnowPause(); markDirty(); renderBanners(); renderCurrent();
}
function checkFontCache() {
  if (!state.saver) return;
  root.classList.add('no-webfont');
  if ('caches' in window) caches.match('fonts/iansui-subset.woff2').then(r => { if (r) root.classList.remove('no-webfont'); }).catch(() => {});
}

/* ================= 橫幅、提示、toast ================= */
function renderBanners() {
  let h = '';
  if (navigator.onLine === false) { const at = store.get('dataAt'); h += `<div class="banner warn" role="status"><p>目前沒有網路。${at ? '顯示的是上次儲存的資料（' + esc(dayLabel(at)) + '）。' : ''}清單、距離與收藏仍可使用；直播與照片需要網路。</p></div>`; }
  if (inAppBrowser) h += '<div class="banner"><p>建議用 Safari 或 Chrome 開啟，定位和加到主畫面才能正常使用。</p><button type="button" class="mini-btn plain" data-act="copy-url">複製網址</button></div>';
  if (state.saver) h += '<button type="button" class="badge" data-act="saver-off" aria-label="省流量模式開啟中，點一下關閉"><span>省流量模式・點一下關閉</span></button>';
  $('#banners').innerHTML = h;
  requestAnimationFrame(measure);
}
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; clearTimeout(toastT); toastT = setTimeout(() => { t.textContent = ''; }, 4200); }
const notice = { kind: null, pri: 0 };
function showNotice(kind, pri, html) {
  if (notice.kind && notice.pri > pri) return false;
  const n = $('#notice'); notice.kind = kind; notice.pri = pri; n.innerHTML = html; n.hidden = false; return true;
}
function hideNotice(kind) { if (kind && notice.kind !== kind) return; notice.kind = null; notice.pri = 0; const n = $('#notice'); n.hidden = true; n.innerHTML = ''; }
function copyText(text, okMsg) {
  const fb = () => { window.prompt('請複製這段文字：', text); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast(okMsg), fb); else fb();
}
const shareUrl = hash => location.origin + location.pathname + '?openExternalBrowser=1' + (hash || '');

/* ================= PWA：安裝引導、service worker ================= */
let deferredInstall = null, swReg = null;
const installRefresh = () => { state.dirty.add('favs'); state.dirty.add('nearby'); if (state.tab === 'favs') renderFavs(); if (state.tab === 'nearby' && state.loaded) renderNearby(); };
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; installRefresh(); });
window.addEventListener('appinstalled', () => { deferredInstall = null; store.set('installed', 1); hideNotice('install'); installRefresh(); toast('已安裝到主畫面。'); });
/* 加到主畫面的提醒（使用者 2026-12-12 指定）：首頁內容流裡一張固定的小卡＋收藏頁設定區的常駐入口；已安裝就都不顯示。
   關閉後 7 天內不再出現，例外是之後第一次收藏時再出現一次。首頁小卡與分頁列上方的小卡共用這一套判斷，不會同時出現。 */
let installPending = false, hintOpen = false;
const HINT_REST = 7 * 864e5;
const hintSt = () => { const s = store.get('installHint'), o = (s && typeof s === 'object') ? s : {}; return { at: Number(o.at) || 0, fav: !!o.fav }; };   // 存壞了也不拋例外
const hintHidden = () => isInstalled() || Date.now() - hintSt().at < HINT_REST;
function dismissHint() { store.set('installHint', { at: Date.now(), fav: hintSt().fav }); hintOpen = false; hideNotice('install'); installRefresh(); }
const HINT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect class="ln" x="6.5" y="2.5" width="11" height="19" rx="2.2"/><path class="ln" d="M12 8.500v6M9 11.500h6"/></svg>';
function installHintHtml() {
  if (hintHidden()) return '';
  hideNotice('install');   // 首頁小卡出現時，分頁列上方那張安裝小卡就收掉
  let go, more = '';
  if (inAppBrowser) go = '<button type="button" class="mini-btn" data-act="copy-url">複製網址</button>';
  else if (deferredInstall) go = '<button type="button" class="mini-btn" data-act="hint-go">安裝</button>';
  else {
    go = `<button type="button" class="mini-btn" data-act="hint-go" aria-expanded="${hintOpen}" aria-controls="hintMore">${hintOpen ? '收起步驟' : '看步驟'}</button>`;
    if (hintOpen) more = `<div class="more" id="hintMore">${isIOS ? IOS_STEPS : '<p class="sub">打開瀏覽器的選單，選「安裝」或「加到主畫面」。選單裡沒有的話，請改用 Chrome 或 Safari 開啟這個網站。</p>'}</div>`;
  }
  return `<div class="here framed hint" role="region" aria-label="加到主畫面">${HINT_ICON}<div class="txt"><b>加到主畫面</b><span>${inAppBrowser ? '請先用 Safari 或 Chrome 開啟這個網站，才能加到主畫面。' : '下次一點就開，沒網路也能看清單。'}</span></div>` +
    `<div class="acts2">${go}<button type="button" class="mini-btn plain" data-act="hint-close" aria-label="關閉加到主畫面的提醒">關閉</button></div>${more}</div>`;
}
function maybeInstallNotice(afterFav) {
  if (!afterFav || isInstalled()) return;
  const st = hintSt();
  if (Date.now() - st.at < HINT_REST) {   // 關閉過：之後第一次收藏時再出現一次，僅此一次
    if (st.fav) return;
    store.set('installHint', { at: 0, fav: true }); state.dirty.add('nearby');
  }
  if (inAppBrowser) return;                // 內建瀏覽器：頂端橫幅與首頁小卡已經說明要換瀏覽器
  if (state.openCam) { installPending = true; return; }   // 面板開著時提示會被蓋在底下：等面板關了再出現
  if (state.tab === 'nearby') { if (state.loaded) renderNearby(); return; }   // 首頁小卡就在眼前，不再疊一張
  let body;
  if (deferredInstall) body = '<h3>把追景放到主畫面</h3><p>像 App 一樣一點就開，訊號不好時也能看清單。</p><div class="btn-row"><button type="button" class="btn primary" data-act="install">安裝</button><button type="button" class="btn" data-act="install-no">不用了</button></div>';
  else if (isIOS && !/CriOS|FxiOS|EdgiOS/.test(UA)) body = '<h3>把追景加到主畫面</h3><p>收藏比較不會被清掉。在 Safari 點「分享」，再選「加入主畫面」。</p><div class="btn-row"><button type="button" class="btn" data-act="install-how">看詳細步驟</button><button type="button" class="btn" data-act="install-no">不用了</button></div>';   // 完整三步驟在收藏頁，這裡保持精簡不佔半個螢幕
  else return;
  showNotice('install', 2, body);
}
function doInstall() {
  const ev = deferredInstall; if (!ev) return;
  deferredInstall = null; hideNotice('install'); installRefresh();
  ev.prompt(); if (ev.userChoice) ev.userChoice.then(() => { state.dirty.add('favs'); if (state.tab === 'favs') renderFavs(); }).catch(() => {});
}
function showUpdate() {
  showNotice('update', 5, '<h3>有新版本</h3><p>更新後會重新載入頁面，收藏不會不見。</p><div class="btn-row"><button type="button" class="btn primary" data-act="update">更新</button><button type="button" class="btn" data-act="update-later">稍後</button></div>');
}
function showDataUpdate() {
  showNotice('data', 4, '<h3>攝影機資料有更新</h3><p>重新整理後會顯示最新的清單，收藏不會不見。</p><div class="btn-row"><button type="button" class="btn primary" data-act="data-reload">重新整理</button><button type="button" class="btn" data-act="data-later">稍後</button></div>');
}
function initSW() {
  const okHost = location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (!('serviceWorker' in navigator) || !okHost) return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!hadController || reloading) return; reloading = true; location.reload(); });
  // service worker 在背景拿到內容不同的 cameras.json／spots.json：只提示，不自動重載（可能正在看直播）
  navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.type === 'DATA_UPDATED') showDataUpdate(); });
  navigator.serviceWorker.register('sw.js').then(reg => {
    swReg = reg;
    const check = () => { if (reg.waiting && navigator.serviceWorker.controller) showUpdate(); };
    check();
    reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed') check(); }); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    checkFontCache();
  }).catch(() => { /* 註冊失敗時頁面照常運作 */ });
}
function applyUpdate() {
  if (swReg && swReg.waiting) { swReg.waiting.postMessage({ type: 'SKIP_WAITING' }); setTimeout(() => location.reload(), 3000); }
  else location.reload();
}

/* ================= 地圖 ================= */
let map = null, clusters = null, meMarker = null, meCircle = null, userMoved = false;
const markers = new Map();
function spotKind(sp, cams) {
  const sts = cams.map(camState);
  return sts.includes('live') ? 'live' : sts.includes('unknown') ? 'unknown' : 'offline';
}
function spotIcon(sp, cams) {
  const sel = state.openSpot === sp.id, fav = cams.some(c => state.favs.has(c.id));
  const nm = sp.cams.length === 1 && sp.cams[0].nameShort ? sp.cams[0].nameShort : sp.zh;
  return L.divIcon({ className: 'mk' + (sel ? ' sel' : ''), html: miniGlobe(spotKind(sp, cams), fav) + (sel ? `<span class="lbl">${esc(nm)}</span>` : ''), iconSize: [48, 58], iconAnchor: [24, 56] });
}
function initMap() {
  if (map || !window.L || !L.markerClusterGroup) return !!map;
  const B = L.latLngBounds([HOKKAIDO.s, HOKKAIDO.w], [HOKKAIDO.n, HOKKAIDO.e]);
  map = L.map('map', { zoomControl: false, dragging: true, touchZoom: true, doubleClickZoom: true, scrollWheelZoom: true, minZoom: 5, maxZoom: 17,
    maxBounds: B.pad(0.25), maxBoundsViscosity: 1.0, bounceAtZoomLimits: false, attributionControl: false, zoomAnimation: !reduced(), fadeAnimation: !reduced(), markerZoomAnimation: !reduced() });
  L.control.attribution({ position: 'topleft', prefix: false }).addTo(map);
  L.control.zoom({ position: 'topright', zoomInTitle: '放大', zoomOutTitle: '縮小' }).addTo(map);
  L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', { minZoom: 5, maxZoom: 17, crossOrigin: true,
    attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener"><span lang="ja">地理院タイル</span></a>' }).addTo(map);
  /* 最小縮放：規範寫 6（再小北海道就只剩一小塊）。但螢幕很矮時（橫向的小手機，地圖高度不到 300px）6 級放不下全北海道，
     所以以「看得到全北海道」為準：放得下就用 6，放不下才退到 5。圖磚層與 L.map 的下限因此留在 5。 */
  const fitMin = () => map.setMinZoom(Math.max(5, Math.min(6, map.getBoundsZoom(B, false, L.point(8, 8)))));
  fitMin(); map.on('resize', fitMin);
  map.fitBounds(B, { padding: [12, 12], animate: false });
  clusters = L.markerClusterGroup({
    showCoverageOnHover: false, zoomToBoundsOnClick: true, spiderfyOnMaxZoom: true, disableClusteringAtZoom: 13,
    maxClusterRadius: z => z <= 7 ? 56 : 44, removeOutsideVisibleBounds: true, chunkedLoading: true, animate: !reduced(),
    iconCreateFunction: c => {
      const n = c.getChildCount(), lv = n < 5 ? 1 : n < 15 ? 2 : 3, s = [0, 48, 56, 64][lv];
      return L.divIcon({ className: 'pile pile-' + lv, html: `<span role="img" aria-label="這裡有 ${n} 個景點，點一下放大" style="display:block;width:100%">${PILE_SVG}</span><b aria-hidden="true">${n}</b>`, iconSize: [s, s], iconAnchor: [s / 2, s / 2] });
    }
  });
  map.addLayer(clusters);
  map.on('dragstart', () => { userMoved = true; });
  map.on('click', () => { if (state.openSpot) closeSpot(); });
  ['mapBottom', 'mapGate'].forEach(id => { const el = $('#' + id); L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); });
  $('#legendBody').innerHTML = `<span>${miniGlobe('live')}一個景點（點開看鏡頭）</span><span class="pl">${PILE_SVG}好幾個景點，點一下放大</span><span>${miniGlobe('offline')}離線／非當季</span><span>${miniGlobe('unknown')}未確認</span><span><i></i>你的位置</span>`;
  refreshMarkers(); updateMe();
  return true;
}
function refreshMarkers() {
  if (!map) return;
  clusters.clearLayers(); markers.clear();
  const arr = [];
  filteredSpots().forEach(({ spot, cams }) => {
    if (!cams.length || !spot.hasPos) return;
    const m = L.marker([spot.lat, spot.lng], { icon: spotIcon(spot, cams), title: spot.zh, alt: spot.zh + '，' + cams.length + ' 台攝影機', keyboard: true, riseOnHover: true });
    m.on('click', () => openSpot(spot.id)); m._cams = cams; m._spot = spot;
    markers.set(spot.id, m); arr.push(m);
  });
  clusters.addLayers(arr);
  renderMapSide();
}
function updateMe() {
  if (!map) return;
  if (meMarker) { map.removeLayer(meMarker); meMarker = null; } if (meCircle) { map.removeLayer(meCircle); meCircle = null; }
  const c = state.center; if (!c || c.kind !== 'geo') return;
  if (c.acc > 50) meCircle = L.circle([c.lat, c.lng], { radius: c.acc, color: '#B5475A', weight: 1.2, dashArray: '4 4', fillColor: '#B5475A', fillOpacity: .08, interactive: false }).addTo(map);
  meMarker = L.marker([c.lat, c.lng], { icon: L.divIcon({ className: '', html: '<div class="me"><span class="lbl">你在這裡</span></div>', iconSize: [16, 16], iconAnchor: [8, 8] }), interactive: false, keyboard: false, zIndexOffset: 2000 }).addTo(map);   // 疊在雪球上面，「你在這裡」才不會被蓋住；不接收點擊，不擋雪球
}
function renderMapSide() {
  const el = $('#mapSide'); if (!el) return;
  const c = isDefault() ? null : state.center;   // 預設札幌不是使用者的位置：地圖清單不依它排序、不標距離
  let list = filteredSpots().filter(r => r.cams.length && r.spot.hasPos).map(r => ({ r, km: c ? Math.min.apply(null, r.cams.filter(x => x.hasPos).map(x => haversine(c.lat, c.lng, x.lat, x.lng)).concat(haversine(c.lat, c.lng, r.spot.lat, r.spot.lng) + 1e-9)) : null }));
  if (c) list.sort((a, b) => a.km - b.km);
  el.innerHTML = `<h2 class="h2">${HOLLY}雪球地圖</h2><p class="sub">${list.length} 個景點${filterActive() ? '（已套用「景點」頁的篩選）' : ''}${c ? '，由近到遠' : ''}。點一列，地圖會移到那裡。</p>` +
    (list.length ? '<div class="rows">' + list.map(({ r, km }) => `<button type="button" class="row" style="grid-template-columns:minmax(0,1fr) auto" data-spot="${esc(r.spot.id)}" aria-current="${state.openSpot === r.spot.id}"><span class="mid"><span class="nm">${esc(r.spot.zh)}</span><span class="jp">${esc([r.spot.region, r.spot.area].filter(Boolean).join('・'))}・${r.cams.length} 台</span></span><span class="rt">${km != null ? esc(fmtDist(km, c.acc > 1000)) : ''}</span></button>`).join('') + '</div>' : '<p class="none">沒有符合篩選的景點。</p>');
}
function openSpot(id) { if (state.openSpot === id && location.hash.startsWith('#spot/')) return; go('#spot/' + encodeURIComponent(id), location.hash.startsWith('#spot/')); }
function closeSpot() { if (history.state && history.state.hk) history.back(); else { history.replaceState(null, '', '#map'); route(); } }
function showSpot(id) {
  const prev = state.openSpot, sp = state.spotById.get(id), card = $('#spotCard');
  state.openSpot = sp ? id : null;
  [prev, id].forEach(k => { const m = k && markers.get(k); if (m) m.setIcon(spotIcon(m._spot, m._cams)); });
  $$('#mapSide [data-spot]').forEach(b => b.setAttribute('aria-current', String(b.dataset.spot === state.openSpot)));
  if (!sp) { card.hidden = true; card.innerHTML = ''; return; }
  const m = markers.get(id), cams = m ? m._cams : sp.cams, c = isDefault() ? null : state.center;
  const ds = c ? cams.map(camDist).filter(Boolean).sort((a, b) => a.km - b.km) : [];
  const km = ds.length ? fmtDist(ds[0].km, ds[0].approx) : '';
  card.innerHTML = `<div class="hd"><div><h3 id="spotCardH" tabindex="-1">${esc(sp.zh)}</h3><p>${sp.ja && sp.ja !== sp.zh ? `<span lang="ja">${esc(sp.ja)}</span>・` : ''}${esc([sp.region, sp.area].filter(Boolean).join('・'))}${km ? '・最近的鏡頭距離 ' + esc(km) : ''}・${cams.length} 台鏡頭</p></div>` +
    `<button type="button" class="x" data-act="spot-close" aria-label="關閉景點小卡">${X_ICON}</button></div>` +
    (cams.length ? cams.map(rowHtml).join('') : `<p class="spot-note">${esc(noCamNote(sp))}</p>`);
  card.hidden = false; card.scrollTop = 0;
  if (map && m && prev !== id) {
    const show = () => { if (!map.getBounds().pad(-0.2).contains(m.getLatLng())) map.panTo(m.getLatLng(), { animate: !reduced() }); };
    if (clusters.getVisibleParent(m) !== m) clusters.zoomToShowLayer(m, show); else show();
  }
}
function showMapPage() {
  root.classList.add('map-active'); window.scrollTo(0, 0);
  const gate = $('#mapGate');
  if (state.saver && !state.mapOk) {
    gate.hidden = false;
    gate.innerHTML = '<h3>地圖會用到較多流量</h3><p>省流量模式開啟中。地圖圖磚每次移動都要下載，要繼續嗎？</p><div class="btn-row"><button type="button" class="btn primary tall" data-act="map-ok">仍要開啟</button><a class="btn tall" href="#spots">改看清單</a></div>';
    return;
  }
  gate.hidden = true;
  if (!initMap() && !map) { gate.hidden = false; gate.innerHTML = '<h3>地圖載入失敗</h3><p>請確認網路後重新整理，或先改看清單。</p><div class="btn-row"><button type="button" class="btn" data-act="reload">重新整理</button><a class="btn" href="#spots">改看清單</a></div>'; return; }
  if (state.dirty.has('map')) { refreshMarkers(); state.dirty.delete('map'); }
  requestAnimationFrame(() => map && map.invalidateSize({ animate: false }));
}
function mapLocate() {
  const b = $('#mapLocate'); b.classList.add('busy');
  locate(ok => {
    b.classList.remove('busy');
    if (ok && map) { userMoved = false; map.setView([state.center.lat, state.center.lng], Math.max(map.getZoom(), 11), { animate: !reduced() }); }
    else toast({ denied: '未取得定位權限。可到瀏覽器設定重新允許定位。', outside: '你目前不在北海道，地圖上不顯示你的位置。', timeout: '定位逾時，請再試一次。' }[state.geo.status] || '目前無法取得位置（訊號不佳或在室內）。');
  });
}

/* ================= 攝影機面板 ================= */
let lastFocus = null, imgTimer = 0, agoTimer = 0, lastInteract = Date.now(), busy = false;
['pointerdown', 'keydown', 'scroll'].forEach(ev => window.addEventListener(ev, () => { lastInteract = Date.now(); }, { passive: true, capture: true }));
const ytUrl = cam => cam.videoId ? 'https://www.youtube.com/watch?v=' + cam.videoId : '';
const chUrl = cam => cam.channelId ? 'https://www.youtube.com/channel/' + cam.channelId + '/live' : '';
/* 到 YouTube 看這台：頻道模式的影片 ID 會輪替，一律連頻道的 /live；其餘連影片，沒有影片 ID 才連頻道 */
const ytWatch = cam => useChannel(cam) ? chUrl(cam) : (ytUrl(cam) || chUrl(cam));
const extUrl = cam => cam.viewerUrl || cam.sourceUrl || (cam.type === 'youtube' ? ytWatch(cam) : '');
const isYt = u => /^https?:\/\/([\w-]+\.)*(youtube\.com|youtu\.be)\//i.test(u);
const ext = (url, text, cls) => url ? `<a ${cls ? `class="${cls}" ` : ''}href="${esc(url)}" target="_blank" rel="noopener">${text}</a>` : '';
function flurry(box, n, w, h) {
  if (!box || reduced() || root.classList.contains('no-snow')) return;
  let o = '';
  for (let i = 0; i < n; i++) { const s = 4 + Math.random() * 6; o += `<i style="left:${(8 + Math.random() * 84).toFixed(0)}%;width:${s.toFixed(1)}px;height:${s.toFixed(1)}px;--dx:${((Math.random() * 2 - 1) * w).toFixed(0)}px;--dy:${(-(.35 + Math.random() * .65) * h).toFixed(0)}px;animation-delay:${(Math.random() * .18).toFixed(2)}s"></i>`; }
  box.innerHTML = o; setTimeout(() => { box.innerHTML = ''; }, 1100);
}
function frameIdle(cam) {
  const f = $('#shFrame'); if (!f) return;
  clearInterval(imgTimer); clearInterval(agoTimer);
  const u = $('#shLive'), offline = navigator.onLine === false;
  if (cam.mode === 'yt') {
    const pv = cam.videoId ? ytThumb(cam, true) : cam.sceneSrc;   // 4:3 的 hqdefault 以 cover 鋪進 16:9 的框，上下黑邊剛好被裁掉
    f.innerHTML = `<img src="${esc(pv)}" data-scene="${esc(cam.sceneSrc)}" alt="" width="320" height="180" decoding="async"><button type="button" class="play" data-act="play" aria-label="播放 ${esc(cam.zh)} 即時影像"><span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5v17l14-8.500z"/></svg></span></button>`;
    u.innerHTML = (offline ? '<p>需要網路才能看直播。</p>' : `<p>播放即時影像（會使用較多流量，每分鐘約 5–20 MB）。${state.saver ? '省流量模式下 2 分鐘後自動停止；開頭如果有 YouTube 廣告，同樣會用到流量。' : ''}</p>`) + '<p class="soft">上面是預覽圖，不是現在的畫面。</p>';
  } else if (cam.mode === 'img') {
    if (state.saver || offline) {
      f.innerHTML = `<img src="${esc(cam.sceneSrc)}" alt="" width="320" height="180">${offline ? '' : `<button type="button" class="play" data-act="img-load" aria-label="載入 ${esc(cam.zh)} 的照片"><span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5v17l14-8.500z"/></svg></span></button>`}`;
      u.innerHTML = offline ? '<p>需要網路才能看畫面。</p>' : '<p>省流量模式：點一下看畫面（上面是示意圖）。</p>';
    } else loadStill(cam, true);
  } else {
    f.innerHTML = `<img src="${esc(cam.sceneSrc)}" alt="" width="320" height="180">`;
    u.innerHTML = `<p>這台只能在${isYt(extUrl(cam)) ? ' YouTube ' : '來源網站'}觀看。上面是示意圖，不是現場畫面。</p>`;
  }
}
function loadStill(cam, auto) {
  const f = $('#shFrame'), u = $('#shLive'); if (!f || state.openCam !== cam.id) return;
  let at = 0;
  const paint = () => {
    if (!at) return;
    const stale = Date.now() - at > cam.refreshSec * 2000;
    u.innerHTML = `<p>載入於 ${ago(at)}（日本時間 ${jstHM(new Date(at))}）${stale ? '<span class="amber">・畫面可能不是最新</span>' : ''}</p><p class="soft">這是定時更新的照片，約每 ${Math.round(cam.refreshSec / 60)} 分鐘一張；顯示的是載入時間，不是拍攝時間。</p><div class="btn-row"><button type="button" class="btn" data-act="img-load">${state.saver ? '點一下更新' : '重新載入'}</button></div>`;
  };
  const fetchOne = () => {
    if (state.openCam !== cam.id) return;
    const img = new Image();
    img.alt = cam.zh + ' 即時影像（定時照片）'; img.className = 'contain'; img.decoding = 'async'; img.referrerPolicy = 'strict-origin-when-cross-origin';
    if (!$('img.contain', f)) f.innerHTML = '<span class="spin" role="status" aria-label="載入中"></span>';
    const slow = setTimeout(() => { if (state.openCam === cam.id && !at) u.innerHTML = '<p>訊號較弱，仍在載入…</p><div class="btn-row"><button type="button" class="btn" data-act="img-load">重試</button></div>'; }, 10000);
    img.onload = () => { clearTimeout(slow); if (state.openCam !== cam.id) return; f.innerHTML = ''; f.append(img); at = Date.now(); paint(); };
    img.onerror = () => { clearTimeout(slow); if (state.openCam !== cam.id) return; f.innerHTML = `<img src="${esc(cam.sceneSrc)}" alt="" width="320" height="180">`; at = 0;
      u.innerHTML = `<p>這個鏡頭暫時無法連線。</p><div class="btn-row"><button type="button" class="btn" data-act="img-load">重試</button>${ext(extUrl(cam), '前往來源網站 ↗', 'btn')}</div>`; };
    img.src = bust(cam.imageUrl, 60);
  };
  fetchOne();
  clearInterval(imgTimer); clearInterval(agoTimer);
  agoTimer = setInterval(paint, 30000);
  // 只在面板開著、頁面可見、有網路、5 分鐘內有互動時自動更新；省流量模式改手動
  if (!state.saver) imgTimer = setInterval(() => { if (!document.hidden && navigator.onLine !== false && Date.now() - lastInteract < 5 * 60000) fetchOne(); }, cam.refreshSec * 1000);
}
function startPlayer(cam) {
  if (navigator.onLine === false) return toast('需要網路才能看直播。');
  stopPlayer(false);
  const f = $('#shFrame'), u = $('#shLive'); if (!f) return;
  const q = 'autoplay=1&mute=1&playsinline=1&rel=0';
  const src = useChannel(cam) ? `https://www.youtube-nocookie.com/embed/live_stream?channel=${cam.channelId}&${q}` : `https://www.youtube-nocookie.com/embed/${cam.videoId}?${q}`;
  const fr = document.createElement('iframe');
  fr.src = src; fr.title = cam.zh + ' 即時影像'; fr.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  fr.referrerPolicy = 'strict-origin-when-cross-origin';   // YouTube 嵌入頁需要 Referer
  f.innerHTML = ''; f.append(fr);
  const mins = state.saver ? 2 : 5;
  state.player = { id: cam.id, t: setTimeout(() => stopPlayer(true, true), mins * 60000) };
  // 播放器在 YouTube 的框架裡，本站看不到它有沒有真的播出來，所以文案不說「播放中」，並把備援連結放在播放器正下方
  u.innerHTML = `<p>播放器已載入，靜音開始（點播放器上的喇叭開聲音）。每分鐘約 5–20 MB，${mins} 分鐘後自動停止。</p><div class="btn-row"><button type="button" class="btn" data-act="stop">停止播放</button>${ext(ytWatch(cam), '看不到畫面？到 YouTube 看 ↗', 'btn')}</div><p class="soft">部分頻道會先播一段 YouTube 廣告，播完才是即時畫面。</p>`;
  $('#sheet').dataset.playing = '1';
  store.set('viewed', (store.get('viewed', 0) || 0) + 1);
}
/* 把 iframe 從 DOM 移除（不是隱藏）；同時只會有一個播放器 */
function stopPlayer(restore, auto) {
  if (state.player) { clearTimeout(state.player.t); state.player = null; }
  $$('#shFrame iframe').forEach(n => n.remove()); delete $('#sheet').dataset.playing;
  const cam = state.camById.get(state.openCam);
  if (restore && cam) { frameIdle(cam); if (auto) { const u = $('#shLive'); u.insertAdjacentHTML('afterbegin', '<p>仍在觀看？為了節省流量，已自動停止播放。點播放鍵可以繼續看。</p>'); } }
}
function sheetFavBtn(cam) {
  const on = state.favs.has(cam.id), b = $('#shFav'); if (!b) return;
  b.setAttribute('aria-pressed', String(on)); b.className = 'btn' + (on ? ' on' : '');
  b.innerHTML = (on ? STAR : STAR_OUT) + (on ? '已收藏' : '加入收藏');
}
function renderSheet(cam) {
  const st = camState(cam), sh = $('#sheet'), d = camDist(cam), mode = cam.mode;
  const notes = [];
  if (st === 'unknown') notes.push(cam.notLive ? '直播目前未開放，可能已結束或暫停。可以晚點再試，或到 YouTube 頻道找目前的直播。' : '這台還沒確認過能不能看，可能看不到畫面。');
  if (st === 'offline') notes.push('這個鏡頭暫時無法連線。可以晚點再試，或前往來源網站。');
  if (st === 'offseason') notes.push('現在不是這台攝影機的開放季節（約 ' + fmtMonths(cam.seasonMonths) + '），可能沒有畫面。');
  else if (outOfSeason(cam)) notes.push((/流冰/.test(cam.scene + cam.tags.join('') + cam.zh) ? '流冰季約 ' : '主要季節約 ') + fmtMonths(cam.seasonMonths) + '；現在是季節外，畫面仍可觀看。');
  if (cam.hasPos) { const s = sunTimes(cam.lat, cam.lng), now = Date.now(); if (s && (now > s.set || now < s.rise)) notes.push(`現在是當地夜間（日落 ${jstHM(new Date(now < s.rise ? s.set - 864e5 : s.set))}，日本時間），畫面可能一片漆黑。日本比台灣快 1 小時。`); }
  const links = [];
  if (mode === 'yt') links.push(`<span class="alt-yt">${ext(ytWatch(cam), '看不到畫面？在 YouTube 開啟 ↗')}</span>`);
  if (cam.type === 'youtube' && cam.channelId && !(mode === 'yt' && useChannel(cam))) links.push(ext(chUrl(cam), '到 YouTube 頻道看目前的直播 ↗') + (cam.rotates ? '<span class="soft">（這台的直播網址常更換，舊網址失效時請從這裡找）</span>' : ''));
  const place = [cam.region, cam.area, cam.spotRef && cam.spotRef.zh !== cam.zh ? cam.spotRef.zh : ''].filter(Boolean).join('・');
  const gq = cam.lat + ',' + cam.lng;
  sh.innerHTML =
    `<div class="sheet-top"><span>${tagHtml(cam)}</span><span class="sp"></span><button type="button" class="mini-btn plain" data-act="share">分享</button><button type="button" class="x" id="shClose" data-act="close" aria-label="關閉">${X_ICON}</button></div>` +
    '<div><div class="stage"><div class="stage-snow" aria-hidden="true"></div><svg class="cap" viewBox="0 0 300 22" preserveAspectRatio="none" aria-hidden="true"><path d="M4 16Q2 6 22 8Q40 0 62 7Q84 2 104 8Q130 1 152 7Q176 2 198 8Q222 1 244 7Q268 3 284 9Q300 8 296 16Q286 21 270 17Q250 22 232 17Q210 22 190 17Q168 22 148 17Q126 22 106 17Q84 22 64 17Q42 22 24 17Q10 21 4 16z"/></svg>' +
    '<div class="flurry" id="shFlurry" aria-hidden="true"></div><div class="frame" id="shFrame"></div><div class="stage-base"><span class="collar"></span></div></div>' +
    `<div class="plate"><span id="shName">${esc(cam.zh)}</span>${cam.ja ? `<small lang="ja">${esc(cam.ja)}</small>` : ''}</div></div>` +
    '<div class="under"><div class="under" id="shLive" aria-live="polite"></div>' +
    (mode === 'link' && extUrl(cam) ? ext(extUrl(cam), isYt(extUrl(cam)) ? '到 YouTube 看 ↗' : '開啟外部網站 ↗（日文）', 'btn primary tall') : '') +
    notes.map(n => `<p>${esc(n)}</p>`).join('') + links.filter(Boolean).map(l => `<p class="soft">${l}</p>`).join('') + '</div>' +
    `<div class="dist">${d ? (state.center.kind === 'geo' ? '距離你' : isDefault() ? '距札幌市中心' : '距離「' + esc(state.center.label) + '」') + ' ' + esc(fmtDist(d.km, d.approx)) : esc(place)}<span>${esc([d && place, d && '直線距離', cam.approx && '攝影機位置為約略值', cam.noPos && '位置未公開'].filter(Boolean).join('・'))}</span></div>` +
    '<dl class="facts">' +
    (cam.operator ? `<dt>營運單位</dt><dd>${esc(cam.operator)}</dd>` : '') +
    (cam.viewTarget ? `<dt>拍攝內容</dt><dd>${esc(cam.viewTarget)}</dd>` : '') +
    `<dt>狀態</dt><dd>${esc(stLabel(cam, st))}${cam.verifiedAt ? '・最後確認 ' + esc(cam.verifiedAt) : ''}</dd>` +
    (cam.sourceUrl ? `<dt>畫面來源</dt><dd>${ext(cam.sourceUrl, isYt(cam.sourceUrl) ? '到 YouTube 看原始畫面 ↗' : '到營運單位的網站看原始畫面 ↗')}</dd>` : '') +
    (cam.hasPos ? `<dt>位置</dt><dd>${ext('https://www.google.com/maps/search/?api=1&query=' + gq, '在 Google 地圖開啟 ↗')}</dd>` : '') +
    (cam.showTags.length ? `<dt>標籤</dt><dd>${cam.showTags.map(t => `<span class="pilltag">${esc(t)}</span>`).join(' ')}</dd>` : '') +
    (cam.visitorNote ? `<dt>備註</dt><dd>${esc(cam.visitorNote)}</dd>` : '') + '</dl>' +
    '<div class="acts">' + (cam.hasPos ? `<a class="btn${mode === 'link' ? '' : ' primary'}" href="https://www.google.com/maps/dir/?api=1&destination=${gq}&travelmode=walking" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="ln" d="M4 11.5L20 4l-7.5 16-2-6.500z"/></svg>導航前往</a>` : '<span></span>') +
    '<button type="button" class="btn" id="shFav" data-act="fav" aria-pressed="false"></button></div>' +
    '<p class="tiny"><span lang="ja">映像・画像の著作権は各配信元に帰属します。</span></p>';
  sheetFavBtn(cam); frameIdle(cam);
}
function openSheetUI(id) {
  const cam = state.camById.get(id), sh = $('#sheet'), sc = $('#scrim');
  if (state.openCam === id && !sh.hidden) return;
  stopPlayer(false);
  if (!cam) {
    state.openCam = id;
    sh.innerHTML = `<div class="sheet-top"><span class="sp"></span><button type="button" class="x" id="shClose" data-act="close" aria-label="關閉">${X_ICON}</button></div><div class="empty"><h3 id="shName">找不到這台攝影機</h3><p>它可能已經下架或改了網址。</p><a class="btn primary" href="#spots" data-act="close-to-spots">看全部景點</a></div>`;
  } else { state.openCam = id; renderSheet(cam); document.title = cam.zh + '｜北海道雪球追景'; }
  if (!lastFocus) lastFocus = document.activeElement;
  sh.hidden = false; sc.hidden = false; sh.scrollTop = 0;
  root.classList.add('locked'); $('#app').inert = true; $('#tabs').inert = true; updateSnowPause();
  const show = () => { sh.classList.add('on'); sc.classList.add('on'); const x = $('#shClose'); if (x) x.focus({ preventScroll: true }); setTimeout(() => flurry($('#shFlurry'), 22, 120, 30), 180); };
  if (reduced()) show(); else requestAnimationFrame(() => requestAnimationFrame(show));
}
function closeSheetUI() {
  const sh = $('#sheet'), sc = $('#scrim');
  if (sh.hidden) return;
  stopPlayer(false); clearInterval(imgTimer); clearInterval(agoTimer);
  state.openCam = null;
  sh.classList.remove('on'); sc.classList.remove('on'); root.classList.remove('locked'); $('#app').inert = false; $('#tabs').inert = false;
  const done = () => { if (!state.openCam) { sh.hidden = true; sc.hidden = true; sh.innerHTML = ''; } };
  if (reduced()) done(); else setTimeout(done, 320);
  updateSnowPause();
  const lf = lastFocus; lastFocus = null;
  if (lf && document.contains(lf)) lf.focus({ preventScroll: true });
  if (installPending) { installPending = false; setTimeout(() => maybeInstallNotice(true), 400); }
}
function requestClose() { if (history.state && history.state.hk) history.back(); else { history.replaceState(null, '', '#' + (state.tab || 'spots')); route(); } }
function openCam(id, from) {
  if (busy) return;
  lastFocus = from || document.activeElement;
  const g = from && from.classList && from.classList.contains('globe') ? from : null;
  const goNow = () => go('#cam/' + encodeURIComponent(id));
  if (!g || reduced()) return goNow();
  busy = true; g.classList.add('shaking');
  const b = $('.ball', g); flurry($('.flurry', g), 16, b.offsetWidth * .4, b.offsetHeight * .8);
  setTimeout(() => { g.classList.remove('shaking'); busy = false; goNow(); }, 520);   // 點下到面板滑出不超過 600ms
}

/* ================= 路由 ================= */
/* 預設首頁一律「我附近」（使用者 2026-12-12 指定）；網址帶 hash 時由 route() 先照 hash */
function defaultTab() { return 'nearby'; }
function parseHash() {
  const h = location.hash.replace(/^#\/?/, ''), i = h.indexOf('/'), a = i < 0 ? h : h.slice(0, i);
  let b = i < 0 ? '' : h.slice(i + 1); try { b = decodeURIComponent(b); } catch (e) { /* 原樣使用 */ }
  if (TABS.includes(a)) return { tab: a };
  if (a === 'cam' && b) return { cam: b };
  if (a === 'spot' && b) return { tab: 'map', spot: b };
  return {};
}
function go(hash, replace) {
  if (location.hash === hash) return route();
  if (replace) history.replaceState(history.state, '', hash); else history.pushState({ hk: 1 }, '', hash);
  route();
}
function markDirty() { TABS.forEach(t => state.dirty.add(t)); }
function renderCurrent(force) {
  const t = state.tab; if (!t) return;
  if (!force && !state.dirty.has(t)) return;
  if (t !== 'map') state.dirty.delete(t);
  if (t === 'nearby') renderNearby(); else if (t === 'spots') renderSpots(); else if (t === 'favs') renderFavs(); else if (t === 'map' && map && state.dirty.has('map')) { refreshMarkers(); state.dirty.delete('map'); }
}
function setTab(tab) {
  const changed = state.tab !== tab;
  state.tab = tab;
  $$('.page').forEach(p => { p.hidden = p.id !== 'page-' + tab; });
  $$('.tab').forEach(a => { if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (tab === 'map') showMapPage(); else root.classList.remove('map-active');
  renderCurrent();
  if (changed) { if (tab !== 'map') window.scrollTo(0, 0); updateSnowPause(); }
}
function route() {
  const r = parseHash();
  if (r.cam) {
    if (!state.tab) setTab(defaultTab());
    if (state.loaded || state.loadError) openSheetUI(r.cam);
    return;
  }
  closeSheetUI();
  setTab(r.tab || (location.hash.length > 1 && state.tab) || defaultTab());   // 沒有 hash（含按返回退到進站那一筆）＝預設首頁；#main 這類頁內錨點則留在原分頁
  if (state.tab === 'map') { if (state.loaded) showSpot(r.spot || null); } else if (state.openSpot) showSpot(null);
  document.title = TAB_TITLE[state.tab] + '｜北海道雪球追景';
}
window.addEventListener('hashchange', route);
window.addEventListener('popstate', route);

/* ================= 版面量測（頁首、分頁列高度會隨字級改變） ================= */
function measure() {
  const top = $('#top'), tabs = $('#tabs'), rail = mqRail.matches;
  root.style.setProperty('--top-h', top.offsetHeight + 'px');
  root.style.setProperty('--tabbar-h', (rail ? 0 : tabs.offsetHeight) + 'px');
  root.style.setProperty('--rail-w', (rail ? tabs.offsetWidth : 0) + 'px');
  const ban = $('#banners');   // 地圖分頁的橫幅浮在地圖上：把左上的圖磚署名往下推到橫幅下方，署名必須始終完整可見
  root.style.setProperty('--map-ban-h', (ban && ban.offsetHeight ? ban.offsetHeight + 6 : 0) + 'px');
  if (map && state.tab === 'map') map.invalidateSize({ animate: false });
}

/* ================= 事件 ================= */
document.addEventListener('click', e => {
  const t = e.target.closest('[data-cam],[data-spot],[data-act],[data-radius],[data-center],[data-ftype],[data-fscene],[data-ffav],[data-area],[data-switch],[data-theme-set]');
  if (!t) return;
  const d = t.dataset, f = state.filter;
  if (d.cam) return openCam(d.cam, t);
  if (d.spot) return openSpot(d.spot);
  if (d.radius != null) { state.radius = Number(d.radius); state.nearLimit = 25; store.set('radius', state.radius); return renderNearby(); }
  if (d.center) return pickCenter(d.center);
  if (d.area) return toggleArea(d.area);
  if (d.ftype) { if (f.types.has(d.ftype)) f.types.delete(d.ftype); else f.types.add(d.ftype); state.shutAreas.clear(); state.dirty.add('map'); return renderSpots(); }
  if (d.fscene) { if (f.scenes.has(d.fscene)) f.scenes.delete(d.fscene); else f.scenes.add(d.fscene); state.shutAreas.clear(); state.dirty.add('map'); return renderSpots(); }
  if (d.ffav) { f.favOnly = !f.favOnly; state.shutAreas.clear(); state.dirty.add('map'); return renderSpots(); }
  if (d.switch === 'saver') return setSaver(!state.saver);
  if (d.switch === 'snow') { setSnow(root.classList.contains('no-snow')); return renderFavs(); }
  if (d.themeSet != null) { setTheme(d.themeSet || null); return renderFavs(); }
  const cam = state.camById.get(state.openCam);
  switch (d.act) {
    case 'locate': return locate();
    case 'picker': state.pickerOpen = !state.pickerOpen; renderNearby(); if (state.pickerOpen) { const h = $('#picker'); if (h) h.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); } return;
    case 'more': state.nearLimit += 24; return renderNearby();
    case 'reload': if (swReg) swReg.update().catch(() => {}); return location.reload();
    case 'reload-data': state.loadError = false; renderCurrent(true); return loadData();
    case 'clear-filter': f.q = ''; f.types.clear(); f.scenes.clear(); f.favOnly = false; state.shutAreas.clear(); { const q = $('#q'); if (q) q.value = ''; } state.dirty.add('map'); return renderSpots();
    case 'export': return exportFavs();
    case 'import-open': { const b = $('#importBox'); b.hidden = !b.hidden; t.setAttribute('aria-expanded', String(!b.hidden)); if (!b.hidden) $('#importText').focus(); return; }
    case 'import': return importFavs($('#importText').value);
    case 'install': return doInstall();
    case 'install-no': case 'hint-close': return dismissHint();
    case 'hint-go': if (deferredInstall) return doInstall(); hintOpen = !hintOpen; return renderNearby();
    case 'install-how': hideNotice('install'); go('#favs'); { const h = $('#h-inst'); if (h) h.scrollIntoView({ block: 'start' }); } return;
    case 'update': return applyUpdate();
    case 'update-later': return hideNotice('update');
    case 'data-reload': return location.reload();
    case 'data-later': return hideNotice('data');
    case 'saver-on': setSaver(true); store.set('saverHint', 1); return hideNotice('saver');
    case 'saver-no': store.set('saverHint', 1); return hideNotice('saver');
    case 'saver-off': return setSaver(false);
    case 'copy-url': return copyText(shareUrl(location.hash), '已複製網址，請貼到 Safari 或 Chrome。');
    case 'map-ok': state.mapOk = true; return showMapPage();
    case 'spot-close': return closeSpot();
    case 'close': return requestClose();
    case 'close-to-spots': e.preventDefault(); history.replaceState(null, '', '#spots'); return route();
    case 'play': return cam && startPlayer(cam);
    case 'stop': return stopPlayer(true);
    case 'img-load': return cam && loadStill(cam);
    case 'fav': if (cam) { const on = toggleFav(cam.id); sheetFavBtn(cam); if (on) flurry($('#shFlurry'), 10, 90, 30); } return;
    case 'share': if (cam) { const url = shareUrl('#cam/' + encodeURIComponent(cam.id)); if (navigator.share) navigator.share({ title: cam.zh + '｜北海道雪球追景', url }).catch(() => {}); else copyText(url, '已複製這台攝影機的連結。'); } return;
  }
});
document.addEventListener('change', e => { if (e.target.id === 'pickSpot') pickCenter(e.target.value); });
$('#scrim').addEventListener('click', requestClose);
$('#mapLocate').addEventListener('click', mapLocate);
$('#btnTheme').addEventListener('click', () => { setTheme(isDark() ? 'light' : 'dark'); state.dirty.add('favs'); if (state.tab === 'favs') renderFavs(); });
$('#btnSnow').addEventListener('click', () => { setSnow(root.classList.contains('no-snow')); state.dirty.add('favs'); if (state.tab === 'favs') renderFavs(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (state.openCam) requestClose(); else if (state.openSpot) closeSpot(); else if (notice.kind && notice.kind !== 'update') hideNotice(); return; }
  if (e.key === 'Tab' && state.openCam) {
    const f = $$('button:not([disabled]),a[href],iframe,select,textarea,input', $('#sheet')).filter(el => el.offsetParent !== null), a = f[0], z = f[f.length - 1];
    if (!a) return;
    if (e.shiftKey && (document.activeElement === a || document.activeElement === $('#sheet'))) { e.preventDefault(); z.focus(); }
    else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  }
});
/* 預覽圖載入失敗時換成手繪示意圖（error 不會冒泡，用捕獲階段） */
document.addEventListener('error', e => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.dataset.scene) return;
  if (img.dataset.fb) { img.style.visibility = 'hidden'; return; }
  img.dataset.fb = '1'; img.classList.remove('hq'); img.src = img.dataset.scene;
  const ball = img.closest('.ball'); if (ball) ball.classList.add('is-scene');
}, true);
/* 鍵盤彈出時收起底部分頁列，並把搜尋框捲到看得見的位置 */
const isTextField = el => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(search|text)$/.test(el.type)));
document.addEventListener('focusin', e => { if (isTextField(e.target) && window.matchMedia('(pointer:coarse)').matches) { root.classList.add('kb-open'); setTimeout(() => e.target.scrollIntoView({ block: 'start', behavior: 'auto' }), 250); } });
document.addEventListener('focusout', e => { if (isTextField(e.target)) root.classList.remove('kb-open'); });
document.addEventListener('visibilitychange', () => { if (document.hidden && state.player) stopPlayer(true); updateSnowPause(); });
window.addEventListener('online', () => { renderBanners(); if (!state.loaded) loadData(); });
window.addEventListener('offline', () => { renderBanners(); if (state.player) stopPlayer(true); });
window.addEventListener('resize', measure);
window.addEventListener('orientationchange', () => setTimeout(measure, 300));
if (window.ResizeObserver) { const ro = new ResizeObserver(measure); ro.observe($('#top')); ro.observe($('#banners')); }
const onMq = (mq, fn) => { if (mq.addEventListener) mq.addEventListener('change', fn); else if (mq.addListener) mq.addListener(fn); };
onMq(mqDark, syncTheme); onMq(mqRail, measure);

/* ================= 啟動 ================= */
function boot() {
  loadFavs();
  const r = Number(store.get('radius', 20)); state.radius = [5, 20, 50, 0].includes(r) ? r : 20;
  const manual = store.get('manual'), last = store.get('lastGeo');
  if (manual && Number.isFinite(manual.lat) && Number.isFinite(manual.lng)) state.center = Object.assign({}, manual, { kind: 'manual' });
  else if (last && Number.isFinite(last.lat) && Number.isFinite(last.lng) && Date.now() - last.ts < GEO_KEEP) state.center = Object.assign({}, last, { kind: 'geo', stale: true });   // 不呼叫定位，只沿用 24 小時內的舊位置（畫面會標「使用 X 前的位置」）
  else state.center = Object.assign({}, DEFAULT_CENTER);   // 沒選過：札幌市中心
  syncTheme(); buildAmbient();
  { const cl = $('#contactLine'), ch = contactHtml(); if (cl && ch) { cl.innerHTML = ch; cl.hidden = false; } }
  if (reduced() && store.get('snow') !== true) root.classList.add('no-snow');
  syncSnow(); measure(); renderBanners();
  try { if (!sessionStorage.getItem('hk.v')) { sessionStorage.setItem('hk.v', '1'); store.set('visits', (store.get('visits', 0) || 0) + 1); } } catch (e) { /* 忽略 */ }
  setTimeout(() => { if (!state.loaded && !state.loadError) { state.showSkel = true; renderCurrent(true); } }, 1000);   // 1 秒內不顯示載入指示
  route(); loadData();
  initSW();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if (isTokyoTz && store.get('saver') == null && !store.get('saverHint') && !state.saver)
    showNotice('saver', 3, '<h3>到日本了！</h3><p>漫遊流量有限的話，可以開啟省流量模式。</p><div class="btn-row"><button type="button" class="btn primary" data-act="saver-on">開啟</button><button type="button" class="btn" data-act="saver-no">不用</button></div>');
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure).catch(() => {});
}
boot();
})();
