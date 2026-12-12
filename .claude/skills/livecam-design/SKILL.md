---
name: livecam-design
description: 北海道 live camera 追景網站的視覺設計規則——使用者選定的 A2「色鉛筆素描本」風：米白素描紙、細鉛筆重複描線、斜向排線填色的雪球，深色模式是深藍灰粉彩紙配白色鉛筆。包含色票 token、排線與框線做法、雪球元件、展開面板、分頁列、動畫、字型（自架手寫字子集）、Leaflet 地圖與雪球堆聚合樣式、實算對比。只要在這個專案裡寫或改任何 CSS、SVG、圖示、插畫、動畫、配色、字體、地圖圖磚或標記樣式、PWA 圖示與主題色，都要先讀這份 skill——即使使用者只說「讓它好看一點」「加點聖誕感」「換個顏色」「調一下雪球」也一樣。
---

# livecam-design：色鉛筆素描本（A2）

## 0. 依據與優先順序

- **視覺的唯一依據是 `demos/demo-a2-pencil.html`**。使用者是看著它說「喜歡」的，正式網站看起來必須就是它。
  本文沒寫到的細節，打開該檔照抄（CSS 在 `<style>` 第 4–387 行，後段「A2 覆寫層」蓋過前段；兩者衝突以覆寫層為準）。
- 本文寫「正式版改為…」的地方（字型、濾鏡、真實畫面、地圖、對比修正、分頁順序），以本文為準，不照 demo。
- 可用性以 `livecam-ux` 為準；衝突時 UX 優先。資料欄位以 `livecam-data-audit` 為準。
- 原創：不仿製既有影視作品的雪球或角色，不用授權不明的素材。插畫一律自己畫 SVG。
- 標記：［實算］＝用 WCAG 2.x 公式或 fonttools 實際算過／跑過；［查證］＝讀過原始頁面或授權檔；［判斷］＝未實機驗證，實作後要在 iPhone Safari 與 Android Chrome 實機確認。

一句話風格：**旅人的色鉛筆素描本**。線是細鉛筆重複描的（兩道略錯開、轉角出頭）；顏色全用斜向排線疊出來，不平塗，紙色一直透出來；留著打稿線與手寫標註。

## 1. 色票 token（照抄 demo 的值）

```css
:root{ /* 淺色＝米白素描紙 */
  --sky-top:#F3EDDF; --sky-bot:#F6F1E6; --desk:#D9D2C2;      /* 頁首底／頁面底／手機框外 */
  --paper:#FAF6EC; --paper-2:#EFE8D8; --drift:#FBF8F0;       /* 卡片亮面／按下／雪堆與分頁列 */
  --line:#4A4F5C; --text:#2B2F3A; --text-soft:#535968;       /* 石墨線／內文／次要文字 */
  --wood:#C99B6B; --wood-deep:#9A6A45; --wood-ink:#3A2415; --wood-wash:#EFDCBE;
  --berry:#B5475A; --berry-text:#9C3347; --berry-soft:#F1D5D6; --on-berry:#FFFFFF;
  --holly:#3F7358; --holly-text:#2F6148; --holly-soft:#D5E4D6;
  --silver:#A7B0BC; --butter:#F0D58C; --glass:#E9F0F3;
  --sea:#E4EDF1; --sea-line:#8FAEC4; --land:#FAF6EC; --flake:#FFFFFF; --flake-edge:rgba(90,110,140,.5);
  color-scheme:light;
}
:root[data-theme="dark"]{ /* 深色＝深藍灰粉彩紙＋白色鉛筆。另在 @media (prefers-color-scheme:dark) 下以 :root:not([data-theme="light"]) 重複同一組 */
  --sky-top:#2E3A4C; --sky-bot:#334154; --desk:#1B222E;
  --paper:#364458; --paper-2:#3E4D63; --drift:#3A485D;
  --line:#E4E8EE; --text:#F4F1E8; --text-soft:#C9D1DD;
  --wood:#C9A27A; --wood-deep:#B58A5E; --wood-ink:#FBEFD9; --wood-wash:#4A4338;
  --berry:#B5475A; --berry-text:#F2A9B3; --berry-soft:#5A3442; --on-berry:#FFFFFF;
  --holly:#7DBD9A; --holly-text:#A8DCBF; --holly-soft:#2F4D42;
  --silver:#8E9DB5; --butter:#F0D58C; --glass:#2A3646;
  --sea:#2B3748; --sea-line:#7F9BBB; --land:#364458; --flake:#EEF2F8; --flake-edge:rgba(0,0,0,0);
  color-scheme:dark;
}
```

- demo 的 `--shade` 是全透明（A2 沒有任何陰影）。**正式版不要有陰影、漸層光澤、模糊**；立體感只靠排線。
- 用色紀律：紙色與石墨線佔絕大部分；**莓紅＝動作、選中、距離標註、你的位置**；**冬青綠＝直播中、篩選選中**；奶油黃＝收藏星星與「未確認」。紅綠不等量並排。
- 主題切換：預設跟系統，頁首「夜晚／白天」按鈕寫 `data-theme` 並記住。`<meta name="theme-color">` 淺色 `#F3EDDF`、深色 `#2E3A4C`（兩個帶 `media` 的 meta）；manifest `background_color:#F6F1E6`、`theme_color:#F3EDDF`。
- PWA 圖示：`#F6F1E6` 紙底上一顆鉛筆線雪球（頁首 logo 的畫法，線寬依尺寸放大到看得見），maskable 版主體縮在中央 80%。

## 2. 筆觸做法

### 2.1 排線填色（hatch）——便宜，保留
兩種載體，數值都以 demo 為準：

**(a) CSS 背景用的排線磁磚** `--h-blue --h-blue2 --h-wood --h-wood-d --h-berry --h-berry-d --h-holly --h-butter --h-paper --h-graph`：
60×60 的 data-URI SVG，直接從 demo `:root` 複製（淺色第 17–21 行、深色第 60–64 行）。寫法一律 `background: var(--h-x), <底色>`。
規格（要新增顏色時照這個做）：45° 斜線（`h-blue2`、`h-wood-d`、`h-holly` 是反向，疊在一起就是交叉排線）；
三組線疊加——細 0.7px／不透明度 .25–.40／`stroke-dasharray="27 2.5 41 3"`（斷筆）、中 1.05px／.38–.62、粗 1.4px／.50–.85；
`stroke-linecap:round`；每條線兩端各偏約 ±1px 讓間距不均；覆蓋率 12–23%［實算］。

| token | 淺色線色 | 深色線色 | 底色 | 用在 |
|---|---|---|---|---|
| `--h-blue`＋`--h-blue2` | #7FA3BF／#9DB6C9 | #A9C4E0／#7F9BBB | `--sea`／`--sky-bot` | 展開面板的舞台背景（交叉排線） |
| `--h-wood` | #A8743F | #D9B48A | `--wood-wash` | 木牌 |
| `--h-wood-d` | #7A4E2C | #D9B48A | `--wood-wash` | 木座頸圈（較密較深） |
| `--h-berry` | #B5475A | #E59AA5 | `--berry-soft` | 選中的分頁 |
| `--h-berry-d` | #8A2A3F | #7E2438 | `--berry` | 主要按鈕 |
| `--h-holly` | #3F7358 | #8CC7A4 | `--holly-soft` | 選中的篩選籤、「重新定位」 |
| `--h-butter` | #C79A2B | #F0D58C | `--paper` | 已收藏／開關開啟 |
| `--h-paper` | #F6F1E6 | #334154 | — | 紙色留白線：蓋在**手繪**場景上；真實照片只蓋外圈（第 6 節） |
| `--h-graph` | #4A4F5C | #DDE3EC | — | 雪球下方的石墨落影（`radial-gradient(closest-side,#000 35%,transparent)` 當 mask，高 11px） |

**(b) 行內 SVG 插畫用的 `<pattern>`**：`hHolly hHolly2 hBerry hBerryB hBerryX hWood hWoodD hButter hBlue hGraph`，從 demo 第 390 行的 `<defs>` 複製（**只複製 `<pattern>`，三個 `<filter>` 不要帶過來**）。
規格：寬 2.3–4px、高 11px 的直條，`patternTransform="rotate(…)"` 轉成斜線——冬青 −50°／38°、莓紅 −40°（交叉用 48°）、木 −60°／36°、奶油與冰藍與石墨 −45°；
每格一條長線（1.2px，.85）＋一條短線（0.66px，.6，只畫 1→7.1）；色值用 `var(--holly)` 等 token，深淺色自動切換。

### 2.2 重複描線的框
```css
--frame: url("…");  /* 60×60 SVG，從 demo 第 16 行（深色第 59 行）複製：四條 3.4px 主線各歪約 1°、兩端超出轉角，再疊四條 2.2px／.55 的第二筆 */
.framed{border:4px solid transparent;border-image:var(--frame) 20 / 8px / 3px stretch;border-radius:3px;box-shadow:none}
```
套用對象：工具鈕、位置籤、按鈕、搜尋框、清單容器、彈出小卡、關閉鈕、木牌、16:9 畫面框。
其餘細框一律 `1.2px–1.4px solid var(--line)`，圓角用不對稱的手畫值（例 `11px 14px 10px 15px / 14px 10px 15px 11px`）；圖示線寬 1.5px（`.ln`），插畫線寬 1.3px（`.il`）。

### 2.3 紙紋——正式版改為靜態圖
demo 的 `--noise` 是含 `feTurbulence` 的 data-URI SVG，鋪在整頁、頁首、面板、分頁列。**正式版改成預先產生的兩張 128×128 可重複 PNG**（`img/paper-light.png`、`img/paper-dark.png`，進 app shell 快取）：
透明底上的隨機顆粒，淺色顆粒 `rgb(97,84,69)`、深色 `rgb(204,219,245)`；每個像素 alpha = clamp(0.7·n − 0.24)（深色 0.45·n − 0.2），n 為 0–1 的雜訊（對應 demo 的 feColorMatrix）。
用一支只靠 Python 標準庫（`zlib`＋`struct` 寫 PNG）的 `scripts/make-paper.py` 產生一次，產物進版控。寫法不變：`background: var(--noise), var(--sky-bot)`。

### 2.4 打稿線與手寫標註
- **打稿線**（只有「離你最近」的大雪球背後有）：demo 的 `GUIDE` SVG——十字虛線 `9 5`、半徑 129 的點線圓 `3 6`、四邊短刻度，`stroke: var(--line)`、0.8px、整組 `opacity:.4`；
  右上一句莓紅手寫「離你最近！」（15px、`rotate(-6deg)`）加一個彎箭頭（1.3px `--berry-text`）。定位 `left:50%; top:6px; width:min(94%,338px); margin-top:-10%`，`pointer-events:none`。
- **距離標註**：`.meta b`——`color:var(--berry-text)`、手寫字 15.5px、`display:inline-block; transform:rotate(-3deg)`，前面加「→ 」。精度差時依 UX 加「約」：「→ 約 1.2 公里」。
- **標題下的雙線**（`SQUIG`）：兩道略彎的線，1.4px 與 0.9px／.55，`stroke:var(--line)`，高 9px。
- 手寫標註是點綴：一個畫面最多一句手寫句子，其餘只有距離數字傾斜。

### 2.5 執行期 SVG 濾鏡：一律不用
demo 把 `filter:url(#pencil|#pencil2|#pencilS)`（feTurbulence＋feDisplacementMap）套在頁首 logo、標題雙線、兩側裝飾、空狀態插畫、頁尾插畫、手繪地圖、展開面板的畫面上。
實際上線的手繪風網站沒有一個用濾鏡模擬筆觸（`research/muuuuu-christmas-refs.md`「共同手法」）；這類濾鏡在手機上每次重繪都要重算，Safari 對 CSS 引用 SVG 濾鏡也不穩［判斷］。**正式版的規則**：

| 質感 | 正式版做法 |
|---|---|
| 排線（2.1）、重複描線框（2.2）、雪球外圈與高光（第 3 節） | SVG pattern／data-URI／一般 stroke，**保留** |
| 紙紋 | 靜態 PNG（2.3） |
| 插畫的「第二筆」與抖動（原 `#pencil2`） | **畫進 SVG 本身**：線稿放一個 `<g id>`，再 `<use href="#…" transform="translate(.9 -.7)" opacity=".42"/>` 疊一次（`#pencil2` 做的就是這件事）；線條端點手動歪 0.5–1px。存成不含 `<filter>` 的靜態 SVG（行內或 `img/*.svg`） |
| 石墨顆粒（原濾鏡的 feComposite） | 放棄，不模擬 |
| 展開面板畫面的 `#pencilS` | 刪除。真實畫面上不加任何東西 |

**禁止**：`filter:url(#…)`、`<filter>` 元素、`backdrop-filter`、`filter:blur()/drop-shadow()`。
唯二允許的 CSS `filter` 是純色彩函式、且只用在不動的東西上：離線／未確認預覽圖的 `grayscale()/saturate()`（3.3）、深色模式的圖磚層（第 7 節）。
任何會動的元素（輕晃的雪球、飄雪、面板、切換中的頁面）、`.app` 整頁容器、Leaflet 的標記與雪球堆都不得帶 `filter`。

## 3. 雪球元件

```html
<button type="button" class="globe globe--sm is-live" data-cam="…" aria-label="小樽運河，道央小樽，距離約 33 公里，直播中，已收藏">
  <span class="g-body">
    <span class="ball">
      <img class="shot" src="…" alt="" loading="lazy" decoding="async" width="320" height="180">
      <!-- RING（必有）；SHINE／ball-snow／ball-sweep（只有大雪球）；ball-star（已收藏）；veil（離線／未確認）；flurry -->
    </span>
    <span class="base"><span class="collar"></span><span class="plate">小樽運河<small lang="ja">小樽運河</small></span></span>
  </span>
  <span class="meta"><span>道央・小樽　<b>33 公里</b></span><span class="tag tag-live"><i></i>直播中</span></span>
</button>
```

### 3.1 結構與尺寸
| 部位 | 規格 |
|---|---|
| `.globe` | 直向 flex、置中、`gap:7px`；整顆是一個 `<button>` |
| `.g-body` | 寬 86%（大：`min(72%,260px)`），`transform-origin:50% 100%`；`::after` 是 11px 高的石墨落影（`--h-graph`） |
| `.ball` | `aspect-ratio:1; border-radius:50%; overflow:hidden; isolation:isolate; border:0; background:var(--glass)` |
| 外圈 `RING` | viewBox 100 的 SVG 疊在球上、`vector-effect:non-scaling-stroke`：兩個略歪的橢圓（rx 48.2 ry 47.5 轉 −12°，1.5px；rx 47.3 ry 48.5 轉 24°，0.9px／.6）＋左上一段補筆弧（1px／.55）＋右下六道 45° 短排線（0.9px／.42）當暗面。`stroke:var(--line)`。照抄 demo 的 `RING` 常數 |
| 高光 `SHINE` | 左上三道白色弧線（1.6／1／0.8px，.95／.8／.6）＋一道短弧。照抄 demo 的 `SHINE` 常數。**只畫線，不做漸層光澤** |
| `.base` | 寬 88%、`margin-top:-8px` 疊住球底 |
| `.collar` | 寬 66%、高 10px、1.2px 線、`border-radius:4px 5px 0 0`、`background:var(--h-wood-d),var(--wood-wash)` |
| `.plate` | 2.2 的框、`background:var(--h-wood),var(--wood-wash)`、`color:var(--wood-ink)`、手寫字 15px（大 20px）、padding `3px 4px 4px`（大 `5px 8px 6px`）；字一定要帶 4.2 的紙色光暈 |
| `.plate small` | 日文原名，內文字體 12px／600；只有大雪球與展開面板顯示 |
| `.meta` | 小：直排置中 13px；大：橫排可換行 14px。地區用 `--text-soft`，距離見 2.4 |

四種尺寸：
- **大**（`.globe--lg`，「我附近」第一顆）：球最大 260px；有打稿線、兩側裝飾（左針葉樹、右雪人，寬 19%、最大 74px、`bottom:64px`）、球內飄雪與掃光。
- **小**（`.globe--sm`）：兩欄 `grid-template-columns:repeat(2,minmax(0,1fr)); gap:22px 10px`，球約 130–160px。只有外圈。
- **清單縮圖**（`.thumb`）：58×58，只有圖＋外圈（demo 的 `ball(c,true)`）；收藏星星 24px 疊在右上 `-6px`。所在的列高 ≥76px。
- **地圖標記**：見第 7 節。

木牌放不下的名稱：最多兩行、`text-wrap:balance`；還是放不下就用短名稱（見第 10 節）。**不要把字級縮到 15px 以下**。

### 3.2 收藏
已收藏的雪球右上（`top:14%; right:16%; width:22%; max-width:44px`）有一顆奶油黃排線星星（`#FBF3D6` 底＋`url(#hButter)`＋1.3px `#3A3F4C` 線），`twinkle` 2.6s。星星壓在畫面邊緣，不蓋中央。

### 3.3 三種狀態（文字＋形狀，不只靠顏色）
| 狀態 | 球內 | 狀態籤 `.tag`（1.2px 線、`--paper` 底、12px） | 地圖標記 |
|---|---|---|---|
| 直播中 `is-live` | 正常畫面 | 9px 冬青綠圓點，`pulse` 1.8s；「直播中」 | 正常迷你雪球 |
| 離線 `is-offline` | 畫面 `filter:grayscale(.95) brightness(.82) contrast(.9)`，中央白字「Zz」（30px，大 54px，四向 2px `#26334D` 描邊）；**不輕晃** | 10×4px 短橫槓，**用 `--text-soft`**（demo 用 `--silver`，對紙只有 2.0，見 4.3）；「離線」 | 球內改 `--silver` 平塗、樹改 `url(#hGraph)` |
| 未確認 `is-unknown` | 畫面 `filter:saturate(.45) brightness(1.06)`，中央白字「?」；**不輕晃** | 14px 奶油黃圓底＋`#26334D` 的「?」，外加 1.2px `--line` 邊；「未確認」 | 球內只有一個「?」 |

狀態的名稱與判定以 `livecam-data-audit` 為準；這裡只規定畫法。展開面板裡的狀態說明文字放在 16:9 畫面**下方**，不疊在畫面上。

## 4. 字體

### 4.1 決定：自架「芫荽 Iansui」子集當手寫字，內文用系統字
demo 的 Hannotate TC／HanziPen TC 是 macOS 內建字，iPhone 與 Android 沒有，會退回黑體。正式版：

- **手寫字＝芫荽（Iansui）Regular 的自架子集**。以 Fontworks Klee One（硬筆教科書體）為底、補齊台灣常用字的開源字型，是硬筆手寫的筆調［判斷：沒有與 Hannotate 並排目測過，第一版做完要實機比對］。
  - 授權 SIL OFL 1.1，「Copyright 2025 The Iansui Project Authors」，**沒有保留字型名稱（Reserved Font Name）條款**［查證：repo 的 `OFL.txt`］。可子集化、可自架；條件是把授權檔一起放進 repo（`fonts/OFL-Iansui.txt`）。
  - 字元涵蓋［實算］：demo 全部介面字＋`research/cameras-*.md` 出現的所有漢字與假名，共 1,624 字，**缺 0 字**。
  - 子集大小［實算：fonttools、woff2、去 hinting］：介面字＋假名＋ASCII（663 字）148 KB；再加 350 個地名漢字 245 KB；加 700 個 340 KB。約每個漢字 0.28 KB。
  - 其他候選［實算＋查證］：**霞鶩文楷 TC**（同為 Klee 衍生、OFL 無保留名稱、缺 0 字、大小幾乎相同 139／239／334 KB）——可互換，選芫荽是因為它依台灣標準字形補字［判斷］。
    **粉圓 Huninn** 較小（96／163／228 KB）但它是圓體不是手寫，缺 `ゕゖ`，且授權保留了 `open huninn`／`huninn` 名稱，子集檔不能沿用原名——不採用。
- **只有 ≥15px 的字用手寫字**：站名、`h2`／`h3`、木牌名稱、清單的景點名、距離標註、「離你最近！」、按鈕文字。芫荽只有 400 一個字重，小字會太細。
- **≤13px 的字一律用內文字體、字重 600**：分頁標籤、狀態籤、工具鈕標籤、地圖標籤、日文原名、中繼資料。（demo 這些也用手寫字，正式版改掉。）
- 內文、表格、說明：系統字，不載任何 web font。

```css
@font-face{font-family:"Iansui Subset";src:url("fonts/iansui-subset.woff2") format("woff2");font-weight:400;font-display:swap}
:root{
  --f-hand:"Iansui Subset","Hannotate TC","HanziPen TC","PingFang TC","Noto Sans TC","Noto Sans CJK TC","Microsoft JhengHei",sans-serif;
  --f-body:-apple-system,BlinkMacSystemFont,"PingFang TC","Hiragino Sans","Noto Sans TC","Noto Sans CJK TC","Microsoft JhengHei","Yu Gothic",system-ui,sans-serif;
}
.hand{font-family:var(--f-hand);font-weight:400;font-synthesis:none;letter-spacing:.03em}
:lang(ja){font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Noto Sans CJK JP","Yu Gothic",system-ui,sans-serif}
```
（demo 的變數名是 `--f-round`，正式版改名 `--f-hand`。）`<html lang="zh-Hant">`，日文原名包 `<span lang="ja">`，不用手寫字。

**子集化做法**（不是每次部署都跑；資料或文案改動時手動跑一次，產物進版控）：
1. 這台機器沒有 Node 也沒有 `pyftsubset` 指令：先 `python3 -m pip install --user fonttools brotli`，之後用 `python3 -m fontTools.subset`。
2. 原始字型 `https://github.com/ButTaiwan/iansui` 的 `fonts/ttf/Iansui-Regular.ttf`（9.4 MB，**不進 repo**）與 `OFL.txt`（進 repo）。
3. `scripts/font-chars.py`（標準庫即可）產生 `fonts/chars.txt`，字集來源＝
   (a) `index.html` 與 `app.js` 裡的全部 CJK 字元（介面字串）；
   (b) `data/cameras.json` 每筆的中文名稱、短名稱、景點名、地區名（欄位名以 `livecam-data-audit` 為準；日文原名不用手寫字，不收）；
   (c) 固定附上 ASCII 0x20–0x7E 與 `，。、！？：；（）「」・→↗＋－…／％°±`。
4. `python3 -m fontTools.subset Iansui-Regular.ttf --text-file=fonts/chars.txt --flavor=woff2 --no-hinting --layout-features=kern,palt,locl,liga --output-file=fonts/iansui-subset.woff2`
5. **上限 260 KB**；超過就把 (b) 縮成只收短名稱與景點名。`sw.js` 把它放進 app shell 預先快取。
6. 省流量模式開啟且字型還不在快取裡時，不載這個字型（退回系統字；版面不得因此跑掉）。
7. 資料檢核時順便比對 `cameras.json` 的名稱用字是否全在 `chars.txt` 裡；缺字就重跑，否則同一塊木牌會混兩種字。

### 4.2 字級與排線上的字
| 角色 | demo | 正式版 |
|---|---|---|
| 內文 | 15px／1.55 | **16px／1.6** |
| 次要說明 `.sub`、事實表 | 13.5–14.5px | 14px，`--text-soft` |
| 站名 h1／h2／h3 | 20／22／19px 手寫 | 同 demo |
| 木牌 小／大／面板 | 15／20／20px 手寫 | 同 demo |
| 清單景點名 | 17px 手寫 | 同 demo |
| 分頁標籤 | 12.5px 手寫 | 12.5px 內文字體 600 |
| 狀態籤、標籤、地圖標籤、工具鈕 | 10.5–12px | **最小 12px**，內文字體 600 |

**壓在排線上的字一定要有紙色光暈**（demo 的 `--halo`）——這是必要條件，不是裝飾：
```css
.on-hatch{text-shadow:0 0 1.5px var(--halo),0 0 2px var(--halo),0 0 3px var(--halo),0 0 4px var(--halo),0 0 5px var(--halo)}
/* --halo＝該元素的底色：木牌 --wood-wash、冬青籤 --holly-soft、奶油開關 --paper；主要按鈕用 0 0 3px var(--berry) 兩層 */
```
排線上不放 14px 以下的字；`--h-blue` 交叉排線（舞台）上不直接放字。

### 4.3 對比［實算，WCAG 2.x］
純底色上的文字全部達 AA（4.5），`--text` 全部達 7：

| 組合 | 淺色 | 深色 |
|---|---|---|
| `--text` 在 頁面 `--sky-bot`／卡片 `--paper`／按下 `--paper-2` | 11.9／12.4／11.0 | 9.2／8.8／7.6 |
| `--text-soft` 在 同上 | 6.2／6.5／5.7 | 6.7／6.4／5.6 |
| `--berry-text` 在 `--sky-bot`／`--drift`（分頁列）／`--paper-2` | 6.3／6.6／5.8 | 5.5／4.9／4.5 |
| `--holly-text` 在 `--sky-bot` | 6.4 | 6.7 |
| 白字 在 `--berry`（主要按鈕；疊排線後平均 5.8） | 5.2 | 5.2 |
| `--wood-ink` 在 `--wood-wash`（疊排線後平均 9.2／6.9） | 10.9 | 8.6 |
| `--text` 在 `--holly-soft`（疊排線後平均 8.5／6.6） | 10.1 | 8.2 |
| `--line` 對紙（框線；非文字門檻 3） | 7.3 | 8.4 |

不及格的組合與修正：

| 問題（demo 的值） | 實算 | 正式版修正 |
|---|---|---|
| 字剛好壓在一條深排線上、又沒有光暈時：淺色冬青 4.3；深色木牌 3.5、冬青 3.5、奶油 3.0 | <4.5 | 4.2 的光暈為必要；並把**文字後面那張排線磁磚最粗一組線的不透明度壓到**：深色 `--h-wood` .35、`--h-holly` .34、`--h-butter` .29（demo 都是 .50）；淺色 `--h-holly` .61（demo .65）。改 data-URI 裡第三個 `<path>` 的 `opacity`，壓到這個值後即使沒有光暈也有 4.5 |
| 選中分頁的圖示（`--berry-text`）壓在 `--h-berry` 上 | 平均 4.0（淺）／4.2（深）；壓線 1.9／2.0 | **選中分頁的圖示改用 `--text`**；標籤文字仍是 `--berry-text`（在 `--drift` 上 6.6／4.9）。深色 `--h-berry` 最粗線不透明度上限 .42、淺色 .59 |
| 離線狀態籤的短橫槓 `--silver` 對 `--paper` | 2.0（淺） | 改 `--text-soft`（6.5）。深色 `--silver` 是 3.6，可留 |
| `--sea-line` 對紙 | 2.1（淺）／3.6（深） | 只能當裝飾分隔線，不當文字色、不單獨承載資訊 |
| `--butter` 對紙 | 1.3 | 奶油色塊一律加 1.2px `--line` 邊；裡面的字用 `#26334D`（8.8） |
| 你的位置點 `--berry` 對深色紙 | 2.0 | 維持 2.5px 白環＋2px `--line` 外環（白對深色紙 10.4） |
| 最小字 10.5–11px | — | 4.2 的字級表 |

焦點框：`:focus-visible{outline:3px solid var(--berry-text);outline-offset:2px}`（對紙 6.3／5.5）。

## 5. 其他元件（數值同 demo）

- **整頁**：`.app{max-width:430px;margin:0 auto}`，外面是 `--desk`；手機上就是滿版。水平內距 `max(16px, env(safe-area-inset-left/right))`。區塊間距 16px。
- **頁首** `.top`：sticky、`top:env(safe-area-inset-top)`、`background:var(--noise),var(--sky-top)`、下緣 `1.3px solid var(--line)` 加 `box-shadow:0 3.5px 0 -2px var(--sea-line)`（第二道線，不是陰影）。左邊 38×42 的雪球 logo＋站名「北海道雪球追景」＋小字 `LIVE CAMERA`（12px，字距 .22em）；右邊兩顆 50×50 工具鈕（飄雪開關、深淺色），圖示 24px＋標籤。開啟狀態 `background:var(--h-butter),var(--paper)`。
- **位置籤** `.here`：2.2 的框、透明底；莓紅定位圖示＋兩行字＋「重新定位」小鈕（48px 高、`--h-holly`）。
- **按鈕** `.btn`：`min-height:50px`、2.2 的框、`--paper` 底、手寫字 15.5px。主要 `.primary`：`background:var(--h-berry-d),var(--berry)`、白字。已收藏 `.on`：`--h-butter`。按下 `transform:translate(1px,1px)`。
- **篩選籤** `.chip`：外層觸控區 48px 高；內層 36px、1.2px 線、圓角 `17px 20px 16px 21px / 20px 16px 21px 17px`、透明底、14px。選中：`--h-holly` 底、1.6px 線、`rotate(-1.5deg)`。
- **清單** `.rows`：2.2 的框、透明底；每列 `grid-template-columns:58px minmax(0,1fr) auto`、`min-height:76px`、列間 `1px solid var(--sea-line)`；右欄是距離＋狀態籤；標籤小籤 `--holly-soft` 底、`border-radius:9px`、12px。區域標題 `h3` 19px 手寫＋小字說明。
- **搜尋框**：高 50px、2.2 的框、左側 22px 放大鏡、字 16px（小於 16px 時 iOS 會自動放大頁面）。
- **空狀態** `.empty`：`1.4px dashed var(--line)`、透明底、置中；插畫是「虛線畫的空雪球＋虛線星星＋木座＋打瞌睡的小雪人」（170px 寬，照 demo 的 SVG，依 2.5 去濾鏡）；標題 19px 手寫＋一段說明＋主要按鈕。
- **底部分頁列** `.tabs`：fixed、四等分、`background:var(--noise),var(--drift)`、`padding-bottom:calc(6px + env(safe-area-inset-bottom))`；上緣是一條 15px 高的手畫雪堆波浪線（SVG `preserveAspectRatio="none"`，1.3px `--line`，`vector-effect:non-scaling-stroke`）。
  每個分頁 `min-height:60px`：46×32 的圖示膠囊＋標籤。選中：膠囊 `background:var(--h-berry),var(--berry-soft)`、1.2px 線、`translateY(-3px) rotate(-4deg)`（250ms `cubic-bezier(.3,1.6,.5,1)`），標籤 `--berry-text`，圖示 `--text`。
  **順序以 `livecam-ux` 為準：我附近｜地圖｜景點｜收藏**（demo 是地圖在前，不要照抄）。
- **展開面板** `.sheet`：自底部滑上，`max-height:94%`、1.4px 線、上圓角 `10px 14px 0 0 / 12px 9px 0 0`、`background:var(--noise),var(--sky-bot)`；背後 `rgba(19,29,56,.5)` 的遮罩。由上到下：
  狀態籤＋48×48 關閉鈕 → **舞台**（`background:var(--h-blue),var(--sky-bot)`、1.2px 線、頂部一條手畫雪簷）裡放 **16:9 畫面框** → 頸圈＋整寬木牌（中文名 20px 手寫＋日文原名）→ 距離列（17px 手寫＋次要說明）→ 事實表（`dl`，14.5px）→ 動作列（`grid 1.25fr 1fr`：主要動作／收藏）。
  真實畫面的處理見第 6 節。
- **頁尾插畫**：390×112 的雪地場景——雪堆、三棵針葉樹（`hHolly`／`hHolly2`）、莓紅屋頂小木屋（`hBerryX` 屋頂、`hWood` 牆、`hButter` 窗）、冒煙煙囪、戴冬青帽與莓紅圍巾的雪人、下緣一道 `hBlue` 排線。照 demo 的 SVG，依 2.5 去濾鏡。頁尾 `padding-bottom:calc(96px + env(safe-area-inset-bottom))`。demo 的「設計說明」摺疊區不做。
- **圖示**：24px 格、單線 1.5px、圓頭圓角、`currentColor`（demo 的 `.ln`）。主要圖示都配文字標籤。

## 6. 真實攝影機畫面

demo 球裡是手繪場景；正式版是 YouTube 縮圖或攝影機靜態圖。原則：**照片不加工、只換框**——真實影像用圓形裁切、外面套鉛筆外圈，就能和插畫放在一起（參考研究裡唯一被實際驗證過的做法）；任何蓋在畫面中央的東西都會讓她看不清現場。

**雪球裡的預覽圖**
```css
.ball .shot{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:var(--fx,50%) var(--fy,55%);z-index:-1}
.ball::before{content:"";position:absolute;inset:0;background:var(--h-paper);pointer-events:none;
  -webkit-mask-image:radial-gradient(closest-side,transparent 80%,#000 97%);mask-image:radial-gradient(closest-side,transparent 80%,#000 97%)}
```
- 圓形裁切＋`RING` 外圈（必有）。直播中的畫面**不加任何色彩濾鏡**。
- 紙色留白線 `--h-paper`：demo 蓋滿整顆球；**正式版只留最外圈約 20% 半徑**（上面的 mask），中央完全不蓋，讓照片邊緣「畫進紙裡」而不影響辨識［判斷，需實機看效果；看起來突兀就整個拿掉，只留外圈］。清單的 58px 縮圖**完全不蓋**。
- 白色弧線高光、球內飄雪、掃光只放大雪球。
- 縮圖來源與流量規則以 `livecam-ux` 第 4 節為準。YouTube 一律用 `mqdefault.jpg`（320×180，16:9 無黑邊）；`hqdefault` 是 4:3、上下有黑邊，圓形裁切會露出來，不用。圖片寫明 `width`／`height`。
- 16:9 塞進圓形只看得到中間約 56% 的寬度：資料的 `focus` 經 `--fx`／`--fy` 傳入，預設垂直 55%，避免整顆都是天空。雪球只是預覽，不標「即時」。
- **沒有縮圖時**（只有頻道 ID、只能外連、省流量模式下尚未載入的靜態圖、載入失敗）：放手繪場景替代圖——160×90 viewBox 的平塗 SVG，整顆蓋 `--h-paper`（就是 demo 原本的樣子）。
  依場景類別預先畫好一組 `img/scene-*.svg`：市街、公園、運河港口、夜景、湖、溫泉、雪場、纜車、動物園、流冰、雪原（demo `SC` 物件的 12 個場景可直接當底稿）。
  用了替代圖一定要讓人看得出不是現場：中繼列加一個「示意圖」小籤（與狀態籤同樣式）；省流量模式下文案是「點一下看畫面」。

**展開後的 16:9 畫面**
- 畫面框裡只有一樣東西：播放器 iframe、靜態圖，或點擊前的預覽圖＋播放鈕。**框內不疊任何東西**：不蓋 `--h-paper`（demo 的 `.frame::before` 要刪）、沒有狀態標記與說明橫條（demo 的 `.frame .msg`、`.livebadge` 移到框外下方）、飄雪與揚雪粒子不得經過框（`.stage-snow`、`.flurry` 只放在框上方的雪簷帶）。
  理由：YouTube 嵌入規範不允許覆蓋或遮擋播放器，且播放器不得小於 200×200。
- 鉛筆框畫在框外（`border-image-outset`），不佔畫面。雪簷（demo 的 `.cap`）在 demo 裡壓到畫面上緣約 10px：正式版舞台 `padding-top:34px`、雪簷 `top:8px; height:22px`，整條在框之外。
- **尺寸**：demo 的面板與舞台都有左右內距，360px 寬的手機上畫面只剩約 290×163，低於 200px 高的下限。正式版**畫面框左右滿版**（這一段的面板與舞台左右內距為 0），並 `width:100%; aspect-ratio:16/9; min-height:200px`。
- 點擊前：`mqdefault` 鋪滿 16:9＋置中一顆 ≥56px 的播放鈕（`--paper` 圓底、1.4px `--line` 圈、莓紅三角形）；文字與流量提示依 `livecam-ux`。這時還沒有播放器，可以疊按鈕；iframe 建立後按鈕要移除。

## 7. 地圖（Leaflet ＋ leaflet.markercluster）

地圖是**獨立的全螢幕分頁**（依 `livecam-ux`），不是 demo 那張框起來的示意圖；demo 的手繪海岸線、山、樹、指北針都不做。地圖分頁的「紙感」來自頁首下緣的雙線、分頁列的雪堆波浪線，以及鉛筆風的標記。

### 7.1 圖磚：國土地理院「淡色地圖」（不選 OpenStreetMap）
```js
L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png',{
  minZoom:6, maxZoom:17,
  attribution:'<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>'
});
```
- 理由：本來就是低彩度的淡灰藍，放在紙色介面裡不突兀，淺色模式完全不必加濾鏡；免金鑰；政府營運。OSM 標準圖磚顏色雜、要靠濾鏡壓，而且官方明文禁止離線與預抓、不保證可用。
- ［查證：圖磚一覽頁］網址如上；日本全國範圍縮放 5–18；**即時讀取使用只需標明出處、不必申請**；出處寫「国土地理院」或「地理院タイル」並連到圖磚一覽頁。
- ［未查證］該頁沒寫快取與大量下載的規定。保守處理：`sw.js` 只在執行期快取使用者實際看過的圖磚（上限約 200 張、7 天），**不預抓、不做離線地圖包**。
- 署名必須看得見、不被分頁列蓋住：attribution 放右下但容器底部已避開分頁列（見 7.5），或移到左上。樣式 12px、`--paper` 底 85% 不透明、`--text` 字。
- 圖磚只有日文地名：她靠我們的標記認地方，**點開標記一定顯示中文名**，選中的標記旁顯示中文短名稱標籤。
- 容器 `background:var(--sea)`（未載入的圖磚區不閃白）。
- **深色模式**：只在圖磚層加一個純色彩濾鏡——
  ```css
  [data-theme="dark"] .leaflet-container{background:#2E3A4C}
  [data-theme="dark"] .leaflet-tile-pane{filter:invert(.82) hue-rotate(180deg) saturate(.6)}
  ```
  `invert(.82)` 把白 → 約 `#2E2E2E`、黑 → 約 `#D1D1D1`［實算白點；整體觀感為判斷，需實機調］。系統深色的 `@media` 版本同樣要寫。
  實機拖曳若掉格：**拿掉濾鏡**，深色模式下地圖維持淡色（像貼在深色紙上的一張地圖）；不要換成需要金鑰的圖磚。
- 不要用 CARTO／Stadia 等需要金鑰或帳號的圖磚。

### 7.2 標記：迷你雪球（一個景點一顆）
```js
const globeIcon = spot => L.divIcon({className:'mk', html: miniGlobeSvg(spot), iconSize:[48,58], iconAnchor:[24,56], popupAnchor:[0,-52]});
L.marker(latlng,{icon:globeIcon(spot), title:spot.name, alt:spot.name, keyboard:true});
```
- 觸控區 48×58；裡面是 demo `miniGlobe()` 的 SVG（viewBox 30×34，放大到約 40×45）：r=12 的球（`--glass` 底、`--line` 線）、球內白雪堆＋一棵 `url(#hHolly)` 小樹、左上一筆白色高光、下面 16×7.5 的 `url(#hWood)` 木座。線寬 1.2px。
- **標記裡不放照片**（流量與效能）；只有選中後開的底部面板才載入縮圖。
- 已收藏：右上加一顆 `url(#hButter)` 小星星。離線／未確認：見 3.3。
- 選中：一次性的 `scale(1.15) rotate(-6deg)`（200ms）＋外面一圈 2px `--berry`（`box-shadow:0 0 0 2px`，不帶模糊）＋旁邊出現短名稱標籤 `.lbl`（`1px solid var(--line)`、`border-radius:3px`、`--paper` 底、`--text`、12px 內文字體 600、`pointer-events:none`）。

### 7.3 聚合：雪球堆（使用者 2026-12-12 指定）
標記太密時自動合併成一堆並顯示數量，放大後散開；點雪球堆會放大到該區。以下參數是推論值，**尚未實機測試**，上線前在全道視角與札幌／釧路市區各看一次再微調。
```js
const clusters = L.markerClusterGroup({
  showCoverageOnHover: false,
  zoomToBoundsOnClick: true,          // 點雪球堆 → 放大到該區
  spiderfyOnMaxZoom: true,            // 保險：放到最大仍重疊時散開
  disableClusteringAtZoom: 13,        // 市區層級起每個景點各自一顆
  maxClusterRadius: z => z <= 7 ? 56 : 44,   // 全道視角合併得積極一點
  removeOutsideVisibleBounds: true,
  chunkedLoading: true,
  animate: !matchMedia('(prefers-reduced-motion: reduce)').matches,
  iconCreateFunction: c => {
    const n = c.getChildCount(), lv = n < 5 ? 1 : n < 15 ? 2 : 3, s = [0, 48, 56, 64][lv];   // 三級
    return L.divIcon({className:`pile pile-${lv}`, html:`${PILE_SVG}<b>${n}</b>`, iconSize:[s,s], iconAnchor:[s/2,s/2]});
  }
});
```
- **圖示＝demo 的 `pile()`**：三顆迷你雪球疊成一堆（下二上一，各有木座，viewBox 52×50，靜態 SVG、用 `url(#hHolly)`／`url(#hWood)` 排線），右上一顆莓紅圓（`--berry` 底、`--line` 邊）裡面白色數字 `<b>`（12px／800；白對莓紅 5.2［實算］；三位數時圓改成膠囊）。
- **三級大小**：少於 5 個 48px、5–14 個 56px、15 個以上 64px。聚合與單顆標記的觸控區都 ≥48px；想讓圖小一點就縮 SVG，不要縮 `iconSize`。
- 參數的理由：`maxClusterRadius` 由預設 80 降到 44–56，全北海道視角不擁擠、又不會把整個道東併成一顆；`disableClusteringAtZoom: 13` 時 48px 約 600–700 公尺，市區內的景點可以分開。
- 無障礙名稱：圖示元素加 `aria-label="這裡有 N 個景點，點一下放大"`。
- 自訂了 `iconCreateFunction`，只需要 `MarkerCluster.css`，不需要 `MarkerCluster.Default.css`。
- 資料變更時整批 `clusters.clearLayers()` 再 `addLayers(陣列)`。

### 7.4 使用者位置
16px 圓點：`background:var(--berry)`、`2.5px solid #fff`、`box-shadow:0 0 0 2px var(--line)`；外面一道 2px `--berry-text` 的環，`ring` 2.2s ease-out 無限（0.5 → 1.5 倍、淡出）；旁邊 `.lbl`「你在這裡」（莓紅底白字）。`interactive:false`。
精度圓 `L.circle`：`color:'#B5475A', weight:1.2, dashArray:'4 4', fillColor:'#B5475A', fillOpacity:.08`。
（用莓紅而不是一般地圖的藍點，是 demo 的設計：整張圖只有「你」是實心圓點，攝影機都是雪球，兩者形狀不同、不靠顏色區分。）

### 7.5 操作、範圍、版面
```js
const HOKKAIDO = L.latLngBounds([41.30, 139.30], [45.60, 145.90]);   // 與 livecam-data-audit 的範圍框一致
const map = L.map('map', {
  zoomControl: false, dragging: true, touchZoom: true, doubleClickZoom: true, scrollWheelZoom: true,
  minZoom: 6, maxZoom: 17, maxBounds: HOKKAIDO.pad(0.25), maxBoundsViscosity: 1.0, bounceAtZoomLimits: false
});
L.control.zoom({ position: 'topright', zoomInTitle: '放大', zoomOutTitle: '縮小' }).addTo(map);
map.fitBounds(HOKKAIDO, { padding: [12, 12] });   // 初始視角涵蓋全北海道
```
```css
.tab-map{position:fixed;inset:var(--top-h) 0 calc(var(--tabbar-h) + env(safe-area-inset-bottom)) 0;overscroll-behavior:none}
#map{width:100%;height:100%}
html.map-active,html.map-active body{overflow:hidden;overscroll-behavior:none}   /* 擋掉下拉重新整理與橡皮筋 */
```
- 單指拖拉、雙指縮放、雙擊放大都要能用，並**保留 ＋／− 按鈕**。初始視角用 `fitBounds`，不寫死中心與縮放。`maxBounds` 讓地圖拖不出北海道。
- 高度用 `inset` 或 `100dvh`，不用 `100vh`。分頁切回地圖或容器尺寸改變後呼叫 `map.invalidateSize()`。
- 不要對 `#map` 設 `touch-action`；蓋在地圖上的面板與按鈕用 `L.DomEvent.disableClickPropagation`／`disableScrollPropagation`。
- 不在可捲動的頁面裡放可拖曳的內嵌地圖；真要放縮圖地圖，就整張當成「開啟地圖」按鈕。
- 控制項：`.leaflet-bar a` 48×48、`--paper` 底、`--text` 圖示、1.4px `--line` 邊、`border-radius:3px`、無陰影；定位鈕 56px。
- 圖例（demo 地圖下方那一列）改放在地圖左下的小卡或設定說明裡：一個景點／離線／未確認／你的位置，圖形與地圖上一致。

### 7.6 拖曳與縮放時的效能
- 標記與雪球堆不加 `filter`、`drop-shadow`、模糊陰影，不做持續的 CSS 動畫（不輕晃）；只有選中的那一顆有一次性的放大。
- **地圖上不飄雪**：地圖分頁使用中，背景飄雪整個暫停並隱藏。
- 地圖容器與 Leaflet 各層不蓋排線、不鋪紙紋。

## 8. 動畫

| 名稱 | 對象 | 規格 |
|---|---|---|
| 輕晃 `wobble` | `.g-body` | `rotate(-1.1deg ↔ 1.1deg)`，6s `ease-in-out` 無限；每顆 `animation-delay` 依序 −1.3s 錯開 |
| 搖雪 `shake` | 點下的 `.g-body` | 0.62s `ease-in-out` 一次：0 → −8°/−3px → 7°/−5px → −6°/−2px → 4° → −2° → 0（15／32／50／68／84%） |
| 揚雪 `flurry` | 球內 16 顆、面板 22 顆（收藏時 10 顆） | 4–10px 白點（1px `rgba(110,150,195,.4)` 邊）從底部往上散開，0.75s `ease-out`，各自 `--dx`／`--dy`、延遲 0–0.18s；1.1s 後移除節點 |
| 面板 | `.sheet` | 搖雪 600ms 後開啟；`transform` 0.38s `cubic-bezier(.2,.9,.3,1.08)`；遮罩 `opacity` 0.25s；關閉 320ms |
| 背景飄雪 `fall` | `.ambient i` | 4–11px 略不圓的雪片（`border-radius:50% 46% 52% 48%`），`translate3d` 由 −5vh 落到 108vh、中途左右偏 ±36px，11–23s `linear` 無限，不透明度 .5–.9。**手機 12 片**（demo 20 片），z-index 在內容之下 |
| 球內飄雪／掃光 | 只有大雪球 | `ballsnow` 5s linear；`sweep` 9s（72% 的時間停在畫面外） |
| 星星 `twinkle` | 收藏星 | 2.6s，`scale(1↔1.18) rotate(-6°↔8°)` |
| 直播點 `pulse`／位置環 `ring` | | 1.8s／2.2s |
| 分頁切換 `pagein` | `.page` | 0.35s `ease-out`，`opacity .3→1`＋`translateY(8px→0)` |
| 煙 `smoke` | 頁尾煙囪 | 4s，三顆圓各差 0.7s |

規則：
- 只動 `transform` 與 `opacity`。會動的元素不得帶 `filter`（2.5）。
- **從點下到面板開始滑出不超過 600ms**；搖雪期間忽略重複點擊。
- 輕晃只給畫面內的雪球（IntersectionObserver 切 class）；離線與未確認的不晃。
- **「飄雪」開關**（頁首工具鈕，「飄雪中／雪停了」，選擇記在 localStorage）：關閉＝`html.no-snow`，隱藏 `.ambient`、`.ball-snow`、`.stage-snow`，也不產生揚雪粒子。輕晃與搖雪不受這個開關影響。
- 自動暫停飄雪：分頁隱藏（`visibilitychange`）、面板開啟中、地圖分頁使用中、省流量模式。
- **`prefers-reduced-motion: reduce`**：`*,*::before,*::after{animation:none!important;transition:none!important}`；飄雪預設關閉；點雪球不搖、直接開面板；面板直接出現；地圖 `animate:false`。

### 進站讀取畫面（使用者 2026-12-12 指定）

- 位置與相依：`index.html` 的 `<body>` 第一個元素 `#splash`，樣式在 `<head>` 的行內 `<style>`（class 一律 `sp-` 開頭）、插畫是行內 SVG；**不依賴** `tokens.css`、`styles.css`、字型、圖片或 `app.js`。四個樣式表的 `<link>` 因此放在 `#splash` 之後（放在 `<head>` 會擋住第一次繪製）。顏色用 `.splash` 自己的 `--sp-*` 變數，淺色底 `#F6F1E6`（＝manifest `background_color`）、深色底 `#334154`，跟著 `data-theme` 與 `prefers-color-scheme`。
- 畫面：置中一顆色鉛筆雪球（球內：積雪小屋＋門上花圈、掛了紅黃球的聖誕樹與星星、戴聖誕帽圍綠圍巾的雪人、13 片雪），木座上紅緞帶蝴蝶結、左側冬青；球外三顆小星星。下方站名「北海道雪球追景」、讀取字「正在搖一搖雪球…」、五筆逐筆出現的莓紅鉛筆線。全部原創；排線用 SVG `<pattern>`，不用濾鏡。紅綠只當點綴。
- 動畫只用 `transform`／`opacity`：雪球輕晃 `sp-rock` 2.6s ±2.6°、雪 `sp-fall`、星星 `sp-twinkle`、鉛筆線 `sp-draw`。`prefers-reduced-motion` 全部靜止；`html.no-snow`（飄雪關閉或省流量）時雪不飄。
- 收場：`app.js` 的 `loadData()` 結束時呼叫 `window.__splashDone()` → 最短顯示 0.8 秒（不得超過 1.2 秒）→ 淡出 0.3 秒 → 從 DOM 移除（不留在可及性樹、不攔點擊）。同一次載入內不會再出現。
- 保險：JS 8 秒計時自動收場；純 CSS `sp-bye` 在 8.5 秒自動淡出並 `visibility:hidden`；`<noscript>` 直接隱藏；`app.js` 載入失敗（`onerror`）改顯示「沒能載入完成，請確認網路後重新整理。」＋「重新整理」鈕。不得把人卡在讀取畫面。
- 無障礙：`role="status"`、`aria-label="北海道雪球追景，載入中"`，插畫 `aria-hidden`；`position:fixed`，不造成版面位移。
- 尺寸：插畫寬 `min(64vw,44vh,300px)`；橫向且高度 ≤480px 時 `min(40vw,52vh)`。320–1280 寬、直橫向都置中。

## 9. 不要做的事

- 平塗色塊、漸層光澤、陰影、模糊、玻璃反光、斜面浮雕——這一版沒有任何寫實玻璃質感。
- 執行期 SVG 濾鏡、`backdrop-filter`；在會動的元素、整頁容器、地圖標記上加 `filter`。
- 任何東西蓋在 16:9 播放畫面上；排線蓋住雪球預覽的中央；裝飾或飄雪壓在文字、畫面、地圖控制項上。
- 小字用手寫字；14px 以下的字壓在排線上；排線上的字沒有光暈；`--silver`／`--sea-line`／`--butter` 當文字色或單獨承載狀態。
- 紅綠等量並排；一個畫面超過一句手寫句子；每個元件都歪一個角度（只有選中的分頁、選中的籤、距離標註是歪的）。
- 載整套中文字型、從 Google Fonts 直接載；地圖標記放照片；每顆雪球都跑球內飄雪。
- 為了主題縮小觸控目標（主要控制項 ≥48px、分頁 60px、工具鈕 50px）。
- 沒有關閉開關的自動動態；自動播放聲音；狀態只靠顏色。
- 仿製既有作品；授權不明的素材。

## 10. 需要資料配合的欄位（由 `livecam-data-audit` 決定，這裡不定義）

`focus`（預覽圖焦點，已在建議欄位）；木牌與地圖標籤用的**短名稱**（≤6 個全形字）；無縮圖時選替代插畫用的**場景類別**。
資料沒有這些欄位時的退路：短名稱用景點名並允許兩行；焦點用 50%／55%；類別由 `tags` 推斷，推不出來用「雪原」。

## 來源與限制

- 視覺：`demos/demo-a2-pencil.html`（唯一依據）。參考：`research/design.md`（通用部分）、`research/muuuuu-christmas-refs.md`（手繪風網站的共同手法）。
- 實算：對比值、排線覆蓋率、三款字型的字元涵蓋與子集大小。查證：三款字型 repo 內的授權檔、國土地理院圖磚一覽頁。
- **尚未實機驗證**：芫荽在 15px 的觀感與和 Hannotate 的差距、`border-image` 框在 iOS Safari 的呈現、圓形 mask 的排線邊、深色圖磚濾鏡的效能、聚合參數、12 片飄雪加多顆輕晃在低階 Android 的幀率。
  第一版做完要在 iPhone Safari（瀏覽器與主畫面兩種模式）與 Android Chrome 各看一次。
